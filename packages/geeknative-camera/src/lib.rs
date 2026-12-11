//! One-shot camera capture for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Which camera to open. The host opens the device camera and maps this onto its facing setting.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CameraOptions {
    pub facing: String,
}

impl CameraOptions {
    pub fn back() -> Self {
        Self { facing: "back".into() }
    }

    pub fn front() -> Self {
        Self { facing: "front".into() }
    }
}

/// A single still photo. `base64` is the raw JPEG bytes, without a data-URL prefix.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Photo {
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub base64: String,
}

/// Asks the host for camera permission.
pub async fn request_permission() -> Result<String, PluginError> {
    invoke("camera", "request_permission", &serde_json::json!({})).await
}

/// Returns the current permission: `granted`, `denied`, or `undetermined`.
pub async fn get_permission() -> Result<String, PluginError> {
    invoke("camera", "get_permission", &serde_json::json!({})).await
}

/// Opens the device camera. The photo comes back as one full-quality JPEG.
pub async fn capture_photo(options: &CameraOptions) -> Result<Photo, PluginError> {
    invoke("camera", "capture_photo", options).await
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

    fn photo() -> serde_json::Value {
        json!({
            "mime_type": "image/jpeg",
            "width": 4032,
            "height": 3024,
            "base64": "abc",
        })
    }

    #[tokio::test]
    async fn capture_photo_uses_the_shared_plugin_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |method, payload| {
            assert_eq!(method, "capture_photo");
            assert_eq!(payload, r#"{"facing":"back"}"#);
            Ok(photo())
        });
        let shot = capture_photo(&CameraOptions::back()).await.unwrap();
        assert_eq!(shot.mime_type, "image/jpeg");
        assert_eq!(shot.width, 4032);
        assert_eq!(shot.height, 3024);
        assert_eq!(shot.base64, "abc");
    }

    #[tokio::test]
    async fn capture_photo_asks_for_the_front_camera() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |method, payload| {
            assert_eq!(method, "capture_photo");
            assert_eq!(payload, r#"{"facing":"front"}"#);
            Ok(photo())
        });
        let shot = capture_photo(&CameraOptions::front()).await.unwrap();
        assert_eq!(shot.width, 4032);
    }

    #[tokio::test]
    async fn permission_methods_call_the_camera_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |method, payload| {
            assert_eq!(payload, "{}");
            Ok(json!(match method {
                "request_permission" => "granted",
                "get_permission" => "denied",
                other => panic!("unexpected method {other}"),
            }))
        });
        assert_eq!(request_permission().await.unwrap(), "granted");
        assert_eq!(get_permission().await.unwrap(), "denied");
    }

    #[tokio::test]
    async fn capture_photo_returns_the_host_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |_method, _payload| {
            Err(("cancelled".into(), "The camera was dismissed".into()))
        });
        let error = capture_photo(&CameraOptions::back()).await.unwrap_err();
        assert_eq!(error.sdk, "camera");
        assert_eq!(error.code, "cancelled");
        assert_eq!(error.message, "The camera was dismissed");
    }

    #[tokio::test]
    async fn capture_photo_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = capture_photo(&CameraOptions::back()).await.unwrap_err();
        assert_eq!(error.sdk, "camera");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn capture_photo_rejects_a_photo_missing_its_bytes() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |_method, _payload| {
            Ok(json!({ "mime_type": "image/jpeg", "width": 1, "height": 1 }))
        });
        let error = capture_photo(&CameraOptions::back()).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
