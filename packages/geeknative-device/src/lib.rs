//! Device information for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// A snapshot of the device. Fields the platform does not report are `None`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DeviceInfo {
    pub brand: Option<String>,
    pub design_name: Option<String>,
    pub device_name: Option<String>,
    pub device_type: String,
    pub is_device: bool,
    pub manufacturer: Option<String>,
    pub model_id: Option<String>,
    pub model_name: Option<String>,
    pub os_build_fingerprint: Option<String>,
    pub os_build_id: Option<String>,
    pub os_internal_build_id: Option<String>,
    pub os_name: Option<String>,
    pub os_version: Option<String>,
    pub platform_api_level: Option<i32>,
    pub product_name: Option<String>,
    pub supported_cpu_architectures: Option<Vec<String>>,
    pub total_memory: Option<u64>,
}

/// Reads the device snapshot.
pub async fn get_info() -> Result<DeviceInfo, PluginError> {
    invoke("device", "get_info", &serde_json::json!({})).await
}

/// `unknown`, `phone`, `tablet`, `desktop`, or `tv`.
pub async fn get_device_type() -> Result<String, PluginError> {
    invoke("device", "get_device_type", &serde_json::json!({})).await
}

/// Milliseconds since boot. `None` on web. Android skips deep sleep.
pub async fn get_uptime() -> Result<Option<f64>, PluginError> {
    invoke("device", "get_uptime", &serde_json::json!({})).await
}

/// Maximum bytes the Android runtime will use. `None` on iOS and web.
pub async fn get_max_memory() -> Result<Option<i64>, PluginError> {
    invoke("device", "get_max_memory", &serde_json::json!({})).await
}

/// Android system features. Empty on iOS and web.
pub async fn get_platform_features() -> Result<Vec<String>, PluginError> {
    invoke("device", "get_platform_features", &serde_json::json!({})).await
}

/// Whether the device has one Android system feature. False on iOS and web.
pub async fn has_platform_feature(feature: &str) -> Result<bool, PluginError> {
    invoke("device", "has_platform_feature", &serde_json::json!({ "feature": feature })).await
}

/// Best-effort root or jailbreak check. This can be wrong in either direction.
pub async fn is_rooted_experimental() -> Result<bool, PluginError> {
    invoke("device", "is_rooted_experimental", &serde_json::json!({})).await
}

/// Whether Android allows this app to request package installs. False on iOS and web.
pub async fn is_sideloading_enabled() -> Result<bool, PluginError> {
    invoke("device", "is_sideloading_enabled", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn has_platform_feature_uses_the_shared_plugin_host() {
        install_mock_plugin("device", |method, payload| {
            assert_eq!(method, "has_platform_feature");
            assert!(payload.contains("android.hardware.touchscreen"));
            Ok(json!(true))
        });
        let present = has_platform_feature("android.hardware.touchscreen").await.unwrap();
        assert!(present);
        clear_mock_plugins();
    }
}
