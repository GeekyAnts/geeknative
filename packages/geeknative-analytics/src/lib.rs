//! Analytics events for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! Each host fans the call out to its registered providers.

use std::collections::BTreeMap;

use geeknative_sdk_core::{invoke, PluginError};
use serde::Serialize;

const SDK: &str = "analytics";
const NAME_MESSAGE: &str = "name must be 1 to 40 characters, start with a letter, and contain only letters, digits, and underscores";

/// A param or user-property value. Nested objects are not a value.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum AnalyticsValue {
    String(String),
    Number(f64),
    Bool(bool),
}

impl AnalyticsValue {
    /// A string value.
    pub fn string(value: impl Into<String>) -> Self {
        Self::String(value.into())
    }

    /// A finite number.
    pub fn number(value: f64) -> Self {
        Self::Number(value)
    }

    /// A bool.
    pub fn bool(value: bool) -> Self {
        Self::Bool(value)
    }
}

#[derive(Serialize)]
struct EventRequest {
    name: String,
    params: BTreeMap<String, AnalyticsValue>,
}

#[derive(Serialize)]
struct IdentifyRequest {
    user_id: Option<String>,
}

#[derive(Serialize)]
struct PropertyRequest {
    name: String,
    value: AnalyticsValue,
}

#[derive(Serialize)]
struct CollectionRequest {
    enabled: bool,
}

/// Sends one event to every registered provider.
pub async fn track(name: &str, params: &[(&str, AnalyticsValue)]) -> Result<(), PluginError> {
    let request = event_request(name, params)?;
    invoke(SDK, "track", &request).await
}

/// Sends a screen view. The Google Analytics provider records `screen_view`.
pub async fn screen(name: &str, params: &[(&str, AnalyticsValue)]) -> Result<(), PluginError> {
    let request = event_request(name, params)?;
    invoke(SDK, "screen", &request).await
}

/// Sets the current user id. `None` clears it.
pub async fn identify(user_id: Option<&str>) -> Result<(), PluginError> {
    let user_id = match user_id {
        Some(id) => Some(validate_user_id(id)?.to_string()),
        None => None,
    };
    invoke(SDK, "identify", &IdentifyRequest { user_id }).await
}

/// Sets one user property.
pub async fn set_user_property(name: &str, value: AnalyticsValue) -> Result<(), PluginError> {
    validate_name(name)?;
    validate_value(&value)?;
    invoke(SDK, "set_user_property", &PropertyRequest { name: name.to_string(), value }).await
}

/// Clears identity on every registered provider.
pub async fn reset() -> Result<(), PluginError> {
    invoke(SDK, "reset", &serde_json::json!({})).await
}

/// Turns collection on or off. While off, later events are dropped.
pub async fn set_collection_enabled(enabled: bool) -> Result<(), PluginError> {
    invoke(SDK, "set_collection_enabled", &CollectionRequest { enabled }).await
}

fn event_request(name: &str, params: &[(&str, AnalyticsValue)]) -> Result<EventRequest, PluginError> {
    validate_name(name)?;
    if params.len() > 25 {
        return Err(invalid("at most 25 params"));
    }
    let mut map = BTreeMap::new();
    for (key, value) in params {
        validate_name(key)?;
        validate_value(value)?;
        if map.insert((*key).to_string(), value.clone()).is_some() {
            return Err(invalid("param names must be unique"));
        }
    }
    Ok(EventRequest { name: name.to_string(), params: map })
}

fn validate_name(name: &str) -> Result<(), PluginError> {
    let bytes = name.as_bytes();
    let ok = !bytes.is_empty()
        && bytes.len() <= 40
        && bytes[0].is_ascii_alphabetic()
        && bytes[1..].iter().all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_');
    if ok {
        Ok(())
    } else {
        Err(invalid(NAME_MESSAGE))
    }
}

fn validate_user_id(user_id: &str) -> Result<&str, PluginError> {
    if user_id.is_empty() || user_id.len() > 100 {
        Err(invalid("user id must be 1 to 100 characters"))
    } else {
        Ok(user_id)
    }
}

fn validate_value(value: &AnalyticsValue) -> Result<(), PluginError> {
    match value {
        AnalyticsValue::String(text) if text.len() > 100 => Err(invalid("string values must be at most 100 characters")),
        AnalyticsValue::Number(number) if !number.is_finite() => Err(invalid("numbers must be finite")),
        _ => Ok(()),
    }
}

fn invalid(message: &str) -> PluginError {
    PluginError {
        sdk: SDK.to_string(),
        code: "invalid_payload".to_string(),
        message: message.to_string(),
        detail: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct MockGuard;

    impl MockGuard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }

    impl Drop for MockGuard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    fn assert_invalid(error: PluginError, message: &str) {
        assert_eq!(error.sdk, "analytics");
        assert_eq!(error.code, "invalid_payload");
        assert_eq!(error.message, message);
    }

    #[tokio::test]
    async fn track_sends_sorted_params() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("analytics", move |method, payload| {
            assert_eq!(method, "track");
            record.lock().unwrap().push(payload.to_string());
            Ok(json!(null))
        });
        track(
            "purchase",
            &[
                ("qty", AnalyticsValue::number(2.0)),
                ("item", AnalyticsValue::string("mug")),
                ("ok", AnalyticsValue::bool(true)),
            ],
        )
        .await
        .unwrap();
        let raw = seen.lock().unwrap()[0].clone();
        let value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(
            value,
            json!({
                "name": "purchase",
                "params": { "item": "mug", "ok": true, "qty": 2.0 }
            })
        );
    }

    #[tokio::test]
    async fn screen_sends_the_screen_name() {
        let _guard = MockGuard::install();
        install_mock_plugin("analytics", |method, payload| {
            assert_eq!(method, "screen");
            assert_eq!(payload, r#"{"name":"Home","params":{}}"#);
            Ok(json!(null))
        });
        screen("Home", &[]).await.unwrap();
    }

    #[tokio::test]
    async fn identify_sends_null_to_clear_the_user() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("analytics", move |method, payload| {
            assert_eq!(method, "identify");
            record.lock().unwrap().push(payload.to_string());
            Ok(json!(null))
        });
        identify(Some("user-1")).await.unwrap();
        identify(None).await.unwrap();
        assert_eq!(
            seen.lock().unwrap().as_slice(),
            [r#"{"user_id":"user-1"}"#, r#"{"user_id":null}"#]
        );
    }

    #[tokio::test]
    async fn set_user_property_reset_and_collection_send_their_payloads() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("analytics", move |method, payload| {
            record.lock().unwrap().push(format!("{method} {payload}"));
            Ok(json!(null))
        });
        set_user_property("plan", AnalyticsValue::string("pro")).await.unwrap();
        reset().await.unwrap();
        set_collection_enabled(false).await.unwrap();
        assert_eq!(
            seen.lock().unwrap().as_slice(),
            [
                r#"set_user_property {"name":"plan","value":"pro"}"#,
                "reset {}",
                r#"set_collection_enabled {"enabled":false}"#,
            ]
        );
    }

    #[tokio::test]
    async fn names_params_and_values_are_rejected_before_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("analytics", |_method, _payload| {
            panic!("invalid payloads must not reach the host");
        });
        assert_invalid(track("1purchase", &[]).await.unwrap_err(), NAME_MESSAGE);
        assert_invalid(track("purchase", &[("1item", AnalyticsValue::string("mug"))]).await.unwrap_err(), NAME_MESSAGE);
        let too_many = vec![("item", AnalyticsValue::string("mug")); 26];
        assert_invalid(track("purchase", &too_many).await.unwrap_err(), "at most 25 params");
        let repeated = [("item", AnalyticsValue::string("mug")), ("item", AnalyticsValue::string("cup"))];
        assert_invalid(track("purchase", &repeated).await.unwrap_err(), "param names must be unique");
        assert_invalid(
            track("purchase", &[("item", AnalyticsValue::string("m".repeat(101)))]).await.unwrap_err(),
            "string values must be at most 100 characters",
        );
        assert_invalid(
            track("purchase", &[("qty", AnalyticsValue::number(f64::NAN))]).await.unwrap_err(),
            "numbers must be finite",
        );
        assert_invalid(identify(Some("")).await.unwrap_err(), "user id must be 1 to 100 characters");
        assert_invalid(
            set_user_property(&"p".repeat(41), AnalyticsValue::bool(true)).await.unwrap_err(),
            NAME_MESSAGE,
        );
    }

    #[tokio::test]
    async fn track_returns_the_host_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("analytics", |_method, _payload| {
            Err(("not_configured".into(), "No analytics provider is registered".into()))
        });
        let error = track("purchase", &[]).await.unwrap_err();
        assert_eq!(error.sdk, "analytics");
        assert_eq!(error.code, "not_configured");
        assert_eq!(error.message, "No analytics provider is registered");
    }

    #[tokio::test]
    async fn track_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = track("purchase", &[]).await.unwrap_err();
        assert_eq!(error.sdk, "analytics");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn track_rejects_a_response_that_is_not_empty() {
        let _guard = MockGuard::install();
        install_mock_plugin("analytics", |_method, _payload| Ok(json!("sent")));
        let error = track("purchase", &[]).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
