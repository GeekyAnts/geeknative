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

    #[tokio::test]
    async fn capture_photo_uses_the_shared_plugin_host() {
        install_mock_plugin("camera", |method, payload| {
            assert_eq!(method, "capture_photo");
            assert!(payload.contains("back"));
            Ok(json!({
                "mime_type": "image/jpeg",
                "width": 4,
                "height": 3,
                "base64": "abc",
            }))
        });
        let photo = capture_photo(&CameraOptions::back()).await.unwrap();
        assert_eq!(photo.mime_type, "image/jpeg");
        assert_eq!(photo.width, 4);
        assert_eq!(photo.base64, "abc");
        clear_mock_plugins();
    }
}
