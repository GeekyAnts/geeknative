//! Screen orientation for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// The orientation the interface is drawn in.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Orientation {
    Unknown,
    PortraitUp,
    PortraitDown,
    LandscapeLeft,
    LandscapeRight,
}

/// A lock the host can apply. `other` and `unknown` can be read back, and `lock` rejects them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OrientationLock {
    Default,
    All,
    Portrait,
    PortraitUp,
    PortraitDown,
    Landscape,
    LandscapeLeft,
    LandscapeRight,
    Other,
    Unknown,
}

impl OrientationLock {
    fn can_apply(self) -> bool {
        !matches!(self, Self::Other | Self::Unknown)
    }
}

/// The orientation the screen is drawn in right now.
pub async fn get_orientation() -> Result<Orientation, PluginError> {
    invoke("screen_orientation", "get_orientation", &serde_json::json!({})).await
}

/// The lock currently applied. `unknown` until a lock is set on web.
pub async fn get_orientation_lock() -> Result<OrientationLock, PluginError> {
    invoke("screen_orientation", "get_orientation_lock", &serde_json::json!({})).await
}

/// Locks the interface to `policy`. `other` and `unknown` are rejected.
pub async fn lock(policy: OrientationLock) -> Result<(), PluginError> {
    if !policy.can_apply() {
        return Err(PluginError {
            sdk: "screen_orientation".into(),
            code: "invalid_argument".into(),
            message: "orientation lock must be a known policy".into(),
            detail: None,
        });
    }
    invoke("screen_orientation", "lock", &serde_json::json!({ "lock": policy })).await
}

/// Restores the default lock. On iOS that is every orientation except upside down.
pub async fn unlock() -> Result<(), PluginError> {
    invoke("screen_orientation", "unlock", &serde_json::json!({})).await
}

/// Whether this device can apply `policy`. `other` and `unknown` are false.
pub async fn supports_orientation_lock(policy: OrientationLock) -> Result<bool, PluginError> {
    invoke(
        "screen_orientation",
        "supports_orientation_lock",
        &serde_json::json!({ "lock": policy }),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn lock_sends_the_policy_to_the_shared_plugin_host() {
        install_mock_plugin("screen_orientation", |method, payload| {
            assert_eq!(method, "lock");
            assert_eq!(payload, r#"{"lock":"landscape_left"}"#);
            Ok(json!(null))
        });
        lock(OrientationLock::LandscapeLeft).await.unwrap();
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn unlock_asks_the_host_for_the_default_policy() {
        install_mock_plugin("screen_orientation", |method, payload| {
            assert_eq!(method, "unlock");
            assert_eq!(payload, "{}");
            Ok(json!(null))
        });
        unlock().await.unwrap();
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn get_orientation_reads_the_host_value() {
        install_mock_plugin("screen_orientation", |method, payload| {
            assert_eq!(method, "get_orientation");
            assert_eq!(payload, "{}");
            Ok(json!("portrait_up"))
        });
        assert_eq!(get_orientation().await.unwrap(), Orientation::PortraitUp);
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn get_orientation_lock_can_be_unknown() {
        install_mock_plugin("screen_orientation", |_method, _payload| Ok(json!("unknown")));
        assert_eq!(get_orientation_lock().await.unwrap(), OrientationLock::Unknown);
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn supports_orientation_lock_sends_the_policy() {
        install_mock_plugin("screen_orientation", |method, payload| {
            assert_eq!(method, "supports_orientation_lock");
            assert_eq!(payload, r#"{"lock":"portrait_down"}"#);
            Ok(json!(false))
        });
        assert!(!supports_orientation_lock(OrientationLock::PortraitDown).await.unwrap());
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn other_and_unknown_cannot_be_applied() {
        let other = lock(OrientationLock::Other).await.unwrap_err();
        assert_eq!(other.code, "invalid_argument");
        let unknown = lock(OrientationLock::Unknown).await.unwrap_err();
        assert_eq!(unknown.sdk, "screen_orientation");
        assert_eq!(unknown.code, "invalid_argument");
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        install_mock_plugin("screen_orientation", |_method, _payload| {
            Err(("orientation_unavailable".into(), "no activity".into()))
        });
        let error = get_orientation().await.unwrap_err();
        assert_eq!(error.sdk, "screen_orientation");
        assert_eq!(error.code, "orientation_unavailable");
        assert_eq!(error.message, "no activity");
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn an_unknown_orientation_string_is_rejected() {
        install_mock_plugin("screen_orientation", |_method, _payload| Ok(json!("sideways")));
        let error = get_orientation().await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
        clear_mock_plugins();
    }
}
