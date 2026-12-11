//! System photo library and camera for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! The host opens the platform picker. A screen draws the returned `uri` with the platform image view.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// What the system picker should offer.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PickOptions {
    pub media_types: String,
    pub allows_multiple: bool,
    pub selection_limit: u32,
    pub quality: f64,
    pub include_base64: bool,
    pub camera_facing: String,
    pub allows_editing: bool,
    pub aspect_width: Option<u32>,
    pub aspect_height: Option<u32>,
}

impl PickOptions {
    /// One image from the library, at full quality, with no crop UI.
    pub fn library() -> Self {
        Self::images()
    }

    /// One photo from the back camera.
    pub fn camera() -> Self {
        Self::images()
    }

    fn images() -> Self {
        Self {
            media_types: "images".into(),
            allows_multiple: false,
            selection_limit: 0,
            quality: 1.0,
            include_base64: false,
            camera_facing: "back".into(),
            allows_editing: false,
            aspect_width: None,
            aspect_height: None,
        }
    }
}

/// One image or video the person picked.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PickedAsset {
    pub uri: String,
    pub width: u32,
    pub height: u32,
    pub mime_type: String,
    pub kind: String,
    pub file_name: Option<String>,
    pub file_size: Option<u64>,
    pub duration_ms: Option<u64>,
    pub base64: Option<String>,
}

/// A finished pick. Cancel leaves `assets` empty. A failure is a [`PluginError`], not this value.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PickResult {
    pub canceled: bool,
    pub assets: Vec<PickedAsset>,
}

/// Asks the host for camera permission. Returns `granted`, `denied`, or `undetermined`.
pub async fn request_camera_permission() -> Result<String, PluginError> {
    invoke("image_picker", "request_camera_permission", &serde_json::json!({})).await
}

/// Returns the current camera permission: `granted`, `denied`, or `undetermined`.
pub async fn get_camera_permission() -> Result<String, PluginError> {
    invoke("image_picker", "get_camera_permission", &serde_json::json!({})).await
}

/// Asks the host for photo library permission. Returns `granted`, `denied`, or `undetermined`.
pub async fn request_media_library_permission() -> Result<String, PluginError> {
    invoke("image_picker", "request_media_library_permission", &serde_json::json!({})).await
}

/// Returns the current photo library permission: `granted`, `denied`, or `undetermined`.
pub async fn get_media_library_permission() -> Result<String, PluginError> {
    invoke("image_picker", "get_media_library_permission", &serde_json::json!({})).await
}

/// Opens the system camera. A dismiss is `canceled: true` and an empty `assets` list.
pub async fn launch_camera(options: &PickOptions) -> Result<PickResult, PluginError> {
    invoke("image_picker", "launch_camera", options).await
}

/// Opens the system photo library. A dismiss is `canceled: true` and an empty `assets` list.
pub async fn launch_library(options: &PickOptions) -> Result<PickResult, PluginError> {
    invoke("image_picker", "launch_library", options).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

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

    fn asset() -> serde_json::Value {
        json!({
            "uri": "file:///cache/shot.jpg",
            "width": 4,
            "height": 2,
            "mime_type": "image/jpeg",
            "kind": "image",
            "file_name": "shot.jpg",
            "file_size": 128,
            "duration_ms": null,
            "base64": null,
        })
    }

    fn picked() -> serde_json::Value {
        json!({ "canceled": false, "assets": [asset()] })
    }

    #[tokio::test]
    async fn launch_library_uses_the_shared_plugin_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_picker", |method, payload| {
            assert_eq!(method, "launch_library");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["media_types"], "images");
            assert_eq!(body["allows_multiple"], false);
            assert_eq!(body["quality"], 1.0);
            assert_eq!(body["include_base64"], false);
            assert_eq!(body["camera_facing"], "back");
            assert_eq!(body["allows_editing"], false);
            assert!(body["aspect_width"].is_null());
            Ok(picked())
        });
        let result = launch_library(&PickOptions::library()).await.unwrap();
        assert!(!result.canceled);
        assert_eq!(result.assets.len(), 1);
        assert_eq!(result.assets[0].uri, "file:///cache/shot.jpg");
        assert_eq!(result.assets[0].width, 4);
        assert_eq!(result.assets[0].kind, "image");
        assert_eq!(result.assets[0].base64, None);
    }

    #[tokio::test]
    async fn launch_camera_sends_the_facing_and_a_base64_request() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_picker", |method, payload| {
            assert_eq!(method, "launch_camera");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["camera_facing"], "front");
            assert_eq!(body["include_base64"], true);
            assert_eq!(body["media_types"], "videos");
            Ok(picked())
        });
        let mut options = PickOptions::camera();
        options.camera_facing = "front".into();
        options.include_base64 = true;
        options.media_types = "videos".into();
        let result = launch_camera(&options).await.unwrap();
        assert_eq!(result.assets[0].file_name.as_deref(), Some("shot.jpg"));
        assert_eq!(result.assets[0].file_size, Some(128));
    }

    #[tokio::test]
    async fn a_dismissed_picker_is_canceled_with_no_assets() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_picker", |method, _payload| {
            assert_eq!(method, "launch_library");
            Ok(json!({ "canceled": true, "assets": [] }))
        });
        let result = launch_library(&PickOptions::library()).await.unwrap();
        assert!(result.canceled);
        assert!(result.assets.is_empty());
    }

    #[tokio::test]
    async fn permission_methods_call_the_picker_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_picker", |method, payload| {
            assert_eq!(payload, "{}");
            Ok(json!(match method {
                "request_camera_permission" => "granted",
                "get_camera_permission" => "denied",
                "request_media_library_permission" => "undetermined",
                "get_media_library_permission" => "granted",
                other => panic!("unexpected method {other}"),
            }))
        });
        assert_eq!(request_camera_permission().await.unwrap(), "granted");
        assert_eq!(get_camera_permission().await.unwrap(), "denied");
        assert_eq!(request_media_library_permission().await.unwrap(), "undetermined");
        assert_eq!(get_media_library_permission().await.unwrap(), "granted");
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_picker", |_method, _payload| {
            Err(("permission_denied".into(), "camera permission was denied".into()))
        });
        let error = launch_camera(&PickOptions::camera()).await.unwrap_err();
        assert_eq!(error.sdk, "image_picker");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "camera permission was denied");
    }

    #[tokio::test]
    async fn launch_library_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = launch_library(&PickOptions::library()).await.unwrap_err();
        assert_eq!(error.sdk, "image_picker");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn an_asset_without_a_uri_is_rejected() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_picker", |_method, _payload| {
            Ok(json!({
                "canceled": false,
                "assets": [{ "width": 1, "height": 1, "mime_type": "image/jpeg", "kind": "image" }],
            }))
        });
        let error = launch_library(&PickOptions::library()).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
