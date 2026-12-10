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
}

/// Asks the host for location permission. `precise` requests full accuracy.
pub async fn request_permission(precise: bool) -> Result<String, PluginError> {
    invoke("location", "request_permission", &serde_json::json!({ "precise": precise })).await
}

/// Returns the current permission: `granted`, `denied`, or `undetermined`.
pub async fn get_permission() -> Result<String, PluginError> {
    invoke("location", "get_permission", &serde_json::json!({})).await
}

/// Reads the current position.
pub async fn get_current_location(options: &LocationOptions) -> Result<LocationFix, PluginError> {
    invoke("location", "get_current_location", options).await
}

/// Returns the last fix the host already has, if any.
pub async fn get_last_known_location() -> Result<Option<LocationFix>, PluginError> {
    invoke("location", "get_last_known_location", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn get_current_location_uses_the_shared_plugin_host() {
        install_mock_plugin("location", |method, payload| {
            assert_eq!(method, "get_current_location");
            assert!(payload.contains("high"));
            Ok(json!({ "latitude": 12.97, "longitude": 77.59, "accuracy": 5.0 }))
        });
        let fix = get_current_location(&LocationOptions::high()).await.unwrap();
        assert_eq!(fix.latitude, 12.97);
        assert_eq!(fix.longitude, 77.59);
        clear_mock_plugins();
    }
}
