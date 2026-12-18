//! Foldable hinge angle and status for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Whether the hinge is closed, partly open, flat, or not reported.
///
/// Android never reports `closed`. A closed fold there is an angle near `0` with `unknown`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HingeStatus {
    Closed,
    PartiallyOpen,
    FullyOpen,
    Unknown,
}

/// One hinge reading. `angle` is degrees, `0` closed and `180` flat.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hinge {
    pub angle: f64,
    pub status: HingeStatus,
}

/// Whether this build and OS can report a hinge. This is not "this device has a hinge".
///
/// True on Android 11 and later, and on iOS 27.1 when the app was built with that SDK. False on web.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("hinge", "is_available", &serde_json::json!({})).await
}

/// The current hinge, or `None` when the API is unavailable, the device has no hinge,
/// or the window is not receiving hinge updates.
pub async fn get_hinge() -> Result<Option<Hinge>, PluginError> {
    invoke("hinge", "get_hinge", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn get_hinge_reads_angle_and_status() {
        install_mock_plugin("hinge", |method, payload| {
            assert_eq!(method, "get_hinge");
            assert_eq!(payload, "{}");
            Ok(json!({ "angle": 120.0, "status": "partially_open" }))
        });
        let hinge = get_hinge().await.unwrap().unwrap();
        assert_eq!(hinge.angle, 120.0);
        assert_eq!(hinge.status, HingeStatus::PartiallyOpen);
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn a_missing_hinge_is_none() {
        install_mock_plugin("hinge", |method, _payload| {
            assert_eq!(method, "get_hinge");
            Ok(json!(null))
        });
        assert_eq!(get_hinge().await.unwrap(), None);
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn is_available_reads_the_host() {
        install_mock_plugin("hinge", |method, payload| {
            assert_eq!(method, "is_available");
            assert_eq!(payload, "{}");
            Ok(json!(false))
        });
        assert!(!is_available().await.unwrap());
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn an_unknown_status_is_rejected() {
        install_mock_plugin("hinge", |_method, _payload| {
            Ok(json!({ "angle": 10.0, "status": "folded" }))
        });
        assert_eq!(get_hinge().await.unwrap_err().code, "invalid_response");
        clear_mock_plugins();
    }
}
