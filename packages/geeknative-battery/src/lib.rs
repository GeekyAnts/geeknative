//! Battery level and power state for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// One reading of level, charging state, and low-power mode.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PowerState {
    pub battery_level: f64,
    pub battery_state: String,
    pub low_power_mode: bool,
}

/// Whether this device can report a battery. False on the iOS simulator and on browsers without the Battery Status API.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("battery", "is_available", &serde_json::json!({})).await
}

/// Battery level from `0` to `1`, or `-1` when the device does not provide it.
pub async fn get_battery_level() -> Result<f64, PluginError> {
    invoke("battery", "get_battery_level", &serde_json::json!({})).await
}

/// `unknown`, `unplugged`, `charging`, `full`, or `not_charging`.
pub async fn get_battery_state() -> Result<String, PluginError> {
    invoke("battery", "get_battery_state", &serde_json::json!({})).await
}

/// Power Saver on Android, Low Power Mode on iOS. False when the platform does not report it.
pub async fn is_low_power_mode_enabled() -> Result<bool, PluginError> {
    invoke("battery", "is_low_power_mode_enabled", &serde_json::json!({})).await
}

/// Level, charging state, and low-power mode in one reading.
pub async fn get_power_state() -> Result<PowerState, PluginError> {
    invoke("battery", "get_power_state", &serde_json::json!({})).await
}

/// Whether Android battery optimization is on for this app. Always false on iOS and web.
pub async fn is_battery_optimization_enabled() -> Result<bool, PluginError> {
    invoke("battery", "is_battery_optimization_enabled", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn get_power_state_uses_the_shared_plugin_host() {
        install_mock_plugin("battery", |method, _payload| {
            assert_eq!(method, "get_power_state");
            Ok(json!({
                "battery_level": 0.76,
                "battery_state": "unplugged",
                "low_power_mode": true,
            }))
        });
        let power = get_power_state().await.unwrap();
        assert_eq!(power.battery_level, 0.76);
        assert_eq!(power.battery_state, "unplugged");
        assert!(power.low_power_mode);
        clear_mock_plugins();
    }
}
