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

    /// Clears any mock left on this thread, including when a test fails mid-way.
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
    async fn impact_sends_each_style() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("haptic", move |method, payload| {
            assert_eq!(method, "impact");
            record.lock().unwrap().push(payload.to_string());
            Ok(json!(null))
        });
        impact(ImpactStyle::Light).await.unwrap();
        impact(ImpactStyle::Medium).await.unwrap();
        impact(ImpactStyle::Heavy).await.unwrap();
        assert_eq!(
            seen.lock().unwrap().as_slice(),
            [
                r#"{"style":"light"}"#,
                r#"{"style":"medium"}"#,
                r#"{"style":"heavy"}"#,
            ]
        );
    }

    #[tokio::test]
    async fn notification_sends_each_kind() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("haptic", move |method, payload| {
            assert_eq!(method, "notification");
            record.lock().unwrap().push(payload.to_string());
            Ok(json!(null))
        });
        notification(NotificationKind::Success).await.unwrap();
        notification(NotificationKind::Warning).await.unwrap();
        notification(NotificationKind::Error).await.unwrap();
        assert_eq!(
            seen.lock().unwrap().as_slice(),
            [
                r#"{"kind":"success"}"#,
                r#"{"kind":"warning"}"#,
                r#"{"kind":"error"}"#,
            ]
        );
    }

    #[tokio::test]
    async fn selection_calls_the_haptic_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("haptic", |method, payload| {
            assert_eq!(method, "selection");
            assert_eq!(payload, "{}");
            Ok(json!(null))
        });
        selection().await.unwrap();
    }

    #[tokio::test]
    async fn impact_returns_the_host_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("haptic", |_method, _payload| {
            Err(("invalid_payload".into(), "impact style must be light, medium, or heavy".into()))
        });
        let error = impact(ImpactStyle::Medium).await.unwrap_err();
        assert_eq!(error.sdk, "haptic");
        assert_eq!(error.code, "invalid_payload");
        assert_eq!(error.message, "impact style must be light, medium, or heavy");
    }

    #[tokio::test]
    async fn selection_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = selection().await.unwrap_err();
        assert_eq!(error.sdk, "haptic");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn impact_rejects_a_response_that_is_not_empty() {
        let _guard = MockGuard::install();
        install_mock_plugin("haptic", |_method, _payload| Ok(json!("played")));
        let error = impact(ImpactStyle::Light).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
