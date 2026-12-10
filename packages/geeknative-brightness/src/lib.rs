//! Screen brightness for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// How the operating system chooses screen brightness. Android only.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BrightnessMode {
    Unknown,
    Automatic,
    Manual,
}

/// Asks for permission to change system brightness. On Android this opens the system settings screen.
pub async fn request_permission() -> Result<String, PluginError> {
    invoke("brightness", "request_permission", &serde_json::json!({})).await
}

/// Returns the current permission: `granted` or `denied`. iOS is always `granted`.
pub async fn get_permission() -> Result<String, PluginError> {
    invoke("brightness", "get_permission", &serde_json::json!({})).await
}

/// Whether this device can change screen brightness. True on iOS and Android.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("brightness", "is_available", &serde_json::json!({})).await
}

/// Current screen brightness, from `0` to `1`.
pub async fn get_brightness() -> Result<f64, PluginError> {
    invoke("brightness", "get_brightness", &serde_json::json!({})).await
}

/// Sets the app screen brightness. `brightness` is from `0` to `1`.
pub async fn set_brightness(brightness: f64) -> Result<(), PluginError> {
    invoke("brightness", "set_brightness", &serde_json::json!({ "brightness": brightness })).await
}

/// Android system brightness, from `0` to `1`.
pub async fn get_system_brightness() -> Result<f64, PluginError> {
    invoke("brightness", "get_system_brightness", &serde_json::json!({})).await
}

/// Sets the Android system brightness and switches the mode to manual. Needs `WRITE_SETTINGS`.
pub async fn set_system_brightness(brightness: f64) -> Result<(), PluginError> {
    invoke(
        "brightness",
        "set_system_brightness",
        &serde_json::json!({ "brightness": brightness }),
    )
    .await
}

/// Android brightness mode: `unknown`, `automatic`, or `manual`.
pub async fn get_system_brightness_mode() -> Result<BrightnessMode, PluginError> {
    invoke("brightness", "get_system_brightness_mode", &serde_json::json!({})).await
}

/// Sets the Android brightness mode. `unknown` is rejected.
pub async fn set_system_brightness_mode(mode: BrightnessMode) -> Result<(), PluginError> {
    invoke("brightness", "set_system_brightness_mode", &serde_json::json!({ "mode": mode })).await
}

/// Whether the Android activity is following the system brightness.
pub async fn is_using_system_brightness() -> Result<bool, PluginError> {
    invoke("brightness", "is_using_system_brightness", &serde_json::json!({})).await
}

/// Makes the Android activity follow the system brightness again.
pub async fn restore_system_brightness() -> Result<(), PluginError> {
    invoke("brightness", "restore_system_brightness", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn set_brightness_uses_the_shared_plugin_host() {
        install_mock_plugin("brightness", |method, payload| {
            assert_eq!(method, "set_brightness");
            assert!(payload.contains("0.4"));
            Ok(json!(null))
        });
        set_brightness(0.4).await.unwrap();
        clear_mock_plugins();
    }
}
