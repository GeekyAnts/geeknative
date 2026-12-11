//! Encrypted key-value storage for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

const VALUE_BYTES_LIMIT: usize = 2048;

/// When a keychain item can be read. Android and web ignore this.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KeychainAccessible {
    AfterFirstUnlock,
    AfterFirstUnlockThisDeviceOnly,
    Always,
    WhenPasscodeSetThisDeviceOnly,
    AlwaysThisDeviceOnly,
    #[default]
    WhenUnlocked,
    WhenUnlockedThisDeviceOnly,
}

/// Options that follow one key across get, set, and delete.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SecureStoreOptions {
    /// Keychain service on iOS, preferences name on Android. Web ignores it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keychain_service: Option<String>,
    /// iOS keychain accessibility. Defaults to [`KeychainAccessible::WhenUnlocked`].
    #[serde(default)]
    pub keychain_accessible: KeychainAccessible,
    /// Ask for biometrics before the value can be read. iOS only.
    #[serde(default)]
    pub require_authentication: bool,
    /// Prompt shown by the iOS keychain when authentication is required.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authentication_prompt: Option<String>,
    /// iOS keychain access group. Other hosts ignore it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub access_group: Option<String>,
}

#[derive(Serialize)]
struct ItemRequest<'a> {
    key: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<&'a str>,
    #[serde(flatten)]
    options: &'a SecureStoreOptions,
}

/// Stores `value` under `key`. Replaces a value already stored for the same key and options.
pub async fn set_item(key: &str, value: &str, options: &SecureStoreOptions) -> Result<(), PluginError> {
    validate_key(key)?;
    validate_value(value)?;
    invoke(
        "secure_store",
        "set_item",
        &ItemRequest {
            key,
            value: Some(value),
            options,
        },
    )
    .await
}

/// Reads the value stored under `key`. `Ok(None)` means the key is absent.
pub async fn get_item(key: &str, options: &SecureStoreOptions) -> Result<Option<String>, PluginError> {
    validate_key(key)?;
    invoke(
        "secure_store",
        "get_item",
        &ItemRequest {
            key,
            value: None,
            options,
        },
    )
    .await
}

/// Removes the value stored under `key`. Missing keys succeed.
pub async fn delete_item(key: &str, options: &SecureStoreOptions) -> Result<(), PluginError> {
    validate_key(key)?;
    invoke(
        "secure_store",
        "delete_item",
        &ItemRequest {
            key,
            value: None,
            options,
        },
    )
    .await
}

/// Whether this host can store a value.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("secure_store", "is_available", &serde_json::json!({})).await
}

/// Whether the device can ask for a biometric before reading a value.
pub async fn can_use_biometric_authentication() -> Result<bool, PluginError> {
    invoke("secure_store", "can_use_biometric_authentication", &serde_json::json!({})).await
}

fn validate_key(key: &str) -> Result<(), PluginError> {
    let valid = !key.is_empty()
        && key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'));
    if valid {
        Ok(())
    } else {
        Err(error(
            "invalid_key",
            "Secure store keys must be non-empty and contain only letters, digits, '.', '-', and '_'.",
        ))
    }
}

fn validate_value(value: &str) -> Result<(), PluginError> {
    if value.len() <= VALUE_BYTES_LIMIT {
        Ok(())
    } else {
        Err(error(
            "invalid_value",
            "Secure store values must be 2048 bytes or fewer.",
        ))
    }
}

fn error(code: &str, message: &str) -> PluginError {
    PluginError {
        sdk: "secure_store".to_string(),
        code: code.to_string(),
        message: message.to_string(),
        detail: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::{json, Value};
    use std::sync::{Arc, Mutex};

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

    #[tokio::test]
    async fn set_item_sends_the_key_value_and_default_options() {
        let _guard = MockGuard::install();
        let seen = Arc::new(Mutex::new(None));
        let record = Arc::clone(&seen);
        install_mock_plugin("secure_store", move |method, payload| {
            assert_eq!(method, "set_item");
            *record.lock().unwrap() = Some(payload.to_string());
            Ok(json!(null))
        });
        set_item("session.token", "secret", &SecureStoreOptions::default())
            .await
            .unwrap();
        let payload: Value = serde_json::from_str(&seen.lock().unwrap().take().unwrap()).unwrap();
        assert_eq!(payload["key"], "session.token");
        assert_eq!(payload["value"], "secret");
        assert_eq!(payload["keychain_accessible"], "when_unlocked");
        assert_eq!(payload["require_authentication"], false);
        assert!(payload.get("keychain_service").is_none());
        assert!(payload.get("authentication_prompt").is_none());
        assert!(payload.get("access_group").is_none());
    }

    #[tokio::test]
    async fn set_item_sends_custom_options() {
        let _guard = MockGuard::install();
        let seen = Arc::new(Mutex::new(None));
        let record = Arc::clone(&seen);
        install_mock_plugin("secure_store", move |method, payload| {
            assert_eq!(method, "set_item");
            *record.lock().unwrap() = Some(payload.to_string());
            Ok(json!(null))
        });
        let options = SecureStoreOptions {
            keychain_service: Some("auth".into()),
            keychain_accessible: KeychainAccessible::AfterFirstUnlockThisDeviceOnly,
            require_authentication: true,
            authentication_prompt: Some("Unlock".into()),
            access_group: Some("group.example".into()),
        };
        set_item("token", "secret", &options).await.unwrap();
        let payload: Value = serde_json::from_str(&seen.lock().unwrap().take().unwrap()).unwrap();
        assert_eq!(payload["keychain_service"], "auth");
        assert_eq!(payload["keychain_accessible"], "after_first_unlock_this_device_only");
        assert_eq!(payload["require_authentication"], true);
        assert_eq!(payload["authentication_prompt"], "Unlock");
        assert_eq!(payload["access_group"], "group.example");
    }

    #[tokio::test]
    async fn get_item_returns_a_stored_value_or_none() {
        let _guard = MockGuard::install();
        install_mock_plugin("secure_store", |method, payload| {
            assert_eq!(method, "get_item");
            let body: Value = serde_json::from_str(payload).unwrap();
            assert!(body.get("value").is_none());
            if body["key"] == "token" {
                Ok(json!("secret"))
            } else {
                Ok(json!(null))
            }
        });
        let options = SecureStoreOptions::default();
        assert_eq!(get_item("token", &options).await.unwrap().as_deref(), Some("secret"));
        assert_eq!(get_item("missing", &options).await.unwrap(), None);
    }

    #[tokio::test]
    async fn delete_item_sends_the_key_without_a_value() {
        let _guard = MockGuard::install();
        install_mock_plugin("secure_store", |method, payload| {
            assert_eq!(method, "delete_item");
            let body: Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["key"], "token");
            assert!(body.get("value").is_none());
            Ok(json!(null))
        });
        delete_item("token", &SecureStoreOptions::default()).await.unwrap();
    }

    #[tokio::test]
    async fn availability_calls_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("secure_store", |method, payload| {
            assert_eq!(payload, "{}");
            match method {
                "is_available" => Ok(json!(true)),
                "can_use_biometric_authentication" => Ok(json!(false)),
                other => panic!("unexpected method {other}"),
            }
        });
        assert!(is_available().await.unwrap());
        assert!(!can_use_biometric_authentication().await.unwrap());
    }

    #[tokio::test]
    async fn invalid_keys_never_reach_the_host() {
        let _guard = MockGuard::install();
        let calls = Arc::new(Mutex::new(0u32));
        let record = Arc::clone(&calls);
        install_mock_plugin("secure_store", move |_method, _payload| {
            *record.lock().unwrap() += 1;
            Ok(json!(null))
        });
        for key in ["", "has space", "slash/no", "snow☃"] {
            let error = set_item(key, "secret", &SecureStoreOptions::default())
                .await
                .unwrap_err();
            assert_eq!(error.code, "invalid_key");
            assert_eq!(error.sdk, "secure_store");
        }
        assert_eq!(*calls.lock().unwrap(), 0);
        get_item("app.token-1_ok", &SecureStoreOptions::default()).await.unwrap();
        assert_eq!(*calls.lock().unwrap(), 1);
    }

    #[tokio::test]
    async fn values_over_2048_bytes_never_reach_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("secure_store", |_method, _payload| {
            panic!("host should not be called");
        });
        let exact = "a".repeat(2048);
        install_mock_plugin("secure_store", |_method, _payload| Ok(json!(null)));
        set_item("token", &exact, &SecureStoreOptions::default()).await.unwrap();

        install_mock_plugin("secure_store", |_method, _payload| {
            panic!("host should not be called");
        });
        let over = set_item("token", &"a".repeat(2049), &SecureStoreOptions::default())
            .await
            .unwrap_err();
        assert_eq!(over.code, "invalid_value");
        let wide = "é".repeat(1025);
        assert!(wide.len() > 2048);
        let wide_error = set_item("token", &wide, &SecureStoreOptions::default())
            .await
            .unwrap_err();
        assert_eq!(wide_error.code, "invalid_value");
    }

    #[tokio::test]
    async fn set_item_returns_the_host_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("secure_store", |_method, _payload| {
            Err(("keychain".into(), "Keychain error -25300".into()))
        });
        let error = set_item("token", "secret", &SecureStoreOptions::default())
            .await
            .unwrap_err();
        assert_eq!(error.sdk, "secure_store");
        assert_eq!(error.code, "keychain");
        assert_eq!(error.message, "Keychain error -25300");
    }

    #[tokio::test]
    async fn get_item_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = get_item("token", &SecureStoreOptions::default()).await.unwrap_err();
        assert_eq!(error.code, "not_installed");
    }
}
