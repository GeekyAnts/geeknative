//! Foreground location for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// How precise a fix should be. The host maps this onto its own accuracy setting.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocationOptions {
    pub accuracy: String,
}

impl LocationOptions {
    pub fn high() -> Self {
        Self { accuracy: "high".into() }
    }

    pub fn balanced() -> Self {
        Self { accuracy: "balanced".into() }
    }

    pub fn low() -> Self {
        Self { accuracy: "low".into() }
    }
}

/// A single position reading.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LocationFix {
    pub latitude: f64,
    pub longitude: f64,
    pub accuracy: f64,
    /// Human-readable place, typically city, region, and country. `None` when the host cannot resolve it.
    #[serde(default)]
    pub name: Option<String>,
}

/// Asks the host for location permission. `precise` requests full accuracy.
pub async fn request_permission(precise: bool) -> Result<String, PluginError> {
    invoke("location", "request_permission", &serde_json::json!({ "precise": precise })).await
}

/// Returns the current permission: `granted`, `denied`, or `undetermined`.
pub async fn get_permission() -> Result<String, PluginError> {
    invoke("location", "get_permission", &serde_json::json!({})).await
}

/// Reads the current position, including a place name when the host can resolve one.
pub async fn get_current_location(options: &LocationOptions) -> Result<LocationFix, PluginError> {
    invoke("location", "get_current_location", options).await
}

/// Returns the last fix the host already has, if any. The name is filled the same way as a current reading.
pub async fn get_last_known_location() -> Result<Option<LocationFix>, PluginError> {
    invoke("location", "get_last_known_location", &serde_json::json!({})).await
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

    fn fix() -> serde_json::Value {
        json!({ "latitude": 12.97, "longitude": 77.59, "accuracy": 5.0, "name": "Bengaluru, Karnataka, India" })
    }

    #[tokio::test]
    async fn get_current_location_uses_the_shared_plugin_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |method, payload| {
            assert_eq!(method, "get_current_location");
            assert_eq!(payload, r#"{"accuracy":"high"}"#);
            Ok(fix())
        });
        let reading = get_current_location(&LocationOptions::high()).await.unwrap();
        assert_eq!(reading.latitude, 12.97);
        assert_eq!(reading.longitude, 77.59);
        assert_eq!(reading.accuracy, 5.0);
        assert_eq!(reading.name.as_deref(), Some("Bengaluru, Karnataka, India"));
    }

    #[tokio::test]
    async fn a_fix_without_a_name_still_deserializes() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |_method, _payload| {
            Ok(json!({ "latitude": 12.97, "longitude": 77.59, "accuracy": 5.0 }))
        });
        let reading = get_current_location(&LocationOptions::high()).await.unwrap();
        assert_eq!(reading.latitude, 12.97);
        assert_eq!(reading.name, None);
    }

    #[tokio::test]
    async fn accuracy_options_are_sent_as_written() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |method, payload| {
            assert_eq!(method, "get_current_location");
            assert!(payload == r#"{"accuracy":"balanced"}"# || payload == r#"{"accuracy":"low"}"#);
            Ok(fix())
        });
        get_current_location(&LocationOptions::balanced()).await.unwrap();
        get_current_location(&LocationOptions::low()).await.unwrap();
    }

    #[tokio::test]
    async fn permission_methods_call_the_location_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |method, payload| {
            Ok(json!(match method {
                "request_permission" => {
                    assert_eq!(payload, r#"{"precise":true}"#);
                    "granted"
                }
                "get_permission" => {
                    assert_eq!(payload, "{}");
                    "denied"
                }
                other => panic!("unexpected method {other}"),
            }))
        });
        assert_eq!(request_permission(true).await.unwrap(), "granted");
        assert_eq!(get_permission().await.unwrap(), "denied");
    }

    #[tokio::test]
    async fn request_permission_can_ask_for_a_coarse_fix() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |_method, payload| {
            assert_eq!(payload, r#"{"precise":false}"#);
            Ok(json!("granted"))
        });
        assert_eq!(request_permission(false).await.unwrap(), "granted");
    }

    #[tokio::test]
    async fn last_known_location_may_be_absent() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |method, payload| {
            assert_eq!(method, "get_last_known_location");
            assert_eq!(payload, "{}");
            Ok(serde_json::Value::Null)
        });
        assert_eq!(get_last_known_location().await.unwrap(), None);
    }

    #[tokio::test]
    async fn last_known_location_returns_a_fix_when_the_host_has_one() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |_method, _payload| Ok(fix()));
        let reading = get_last_known_location().await.unwrap().unwrap();
        assert_eq!(reading.latitude, 12.97);
        assert_eq!(reading.name.as_deref(), Some("Bengaluru, Karnataka, India"));
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |_method, _payload| {
            Err(("permission_denied".into(), "location permission was denied".into()))
        });
        let error = get_current_location(&LocationOptions::high()).await.unwrap_err();
        assert_eq!(error.sdk, "location");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "location permission was denied");
    }

    #[tokio::test]
    async fn get_current_location_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = get_current_location(&LocationOptions::balanced()).await.unwrap_err();
        assert_eq!(error.sdk, "location");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn a_fix_without_coordinates_is_rejected() {
        let _guard = MockGuard::install();
        install_mock_plugin("location", |_method, _payload| Ok(json!({ "accuracy": 1.0 })));
        let error = get_current_location(&LocationOptions::low()).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
