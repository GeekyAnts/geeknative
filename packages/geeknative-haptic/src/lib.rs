//! Haptic feedback for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Strength of an impact pulse.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ImpactStyle {
    Light,
    Medium,
    Heavy,
}

/// Kind of notification pulse.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotificationKind {
    Success,
    Warning,
    Error,
}

#[derive(Serialize)]
struct ImpactRequest {
    style: ImpactStyle,
}

#[derive(Serialize)]
struct NotificationRequest {
    kind: NotificationKind,
}

/// Plays a short impact pulse.
pub async fn impact(style: ImpactStyle) -> Result<(), PluginError> {
    invoke("haptic", "impact", &ImpactRequest { style }).await
}

/// Plays a notification pulse.
pub async fn notification(kind: NotificationKind) -> Result<(), PluginError> {
    invoke("haptic", "notification", &NotificationRequest { kind }).await
}

/// Plays a selection pulse.
pub async fn selection() -> Result<(), PluginError> {
    invoke("haptic", "selection", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn impact_uses_the_shared_plugin_host() {
        install_mock_plugin("haptic", |method, payload| {
            assert_eq!(method, "impact");
            assert!(payload.contains("medium"));
            Ok(json!(null))
        });
        impact(ImpactStyle::Medium).await.unwrap();
        clear_mock_plugins();
    }
}
