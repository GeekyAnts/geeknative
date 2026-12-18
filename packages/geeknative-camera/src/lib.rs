//! Camera capture, video recording, and barcode scanning for geeknative apps.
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

/// How long to record, and at what quality. `max_duration_seconds` of `0` leaves the limit to the
/// device camera. A desktop browser records for 15 seconds in that case.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct VideoOptions {
    pub facing: String,
    pub max_duration_seconds: u32,
    pub quality: String,
}

impl VideoOptions {
    pub fn back() -> Self {
        Self {
            facing: "back".into(),
            max_duration_seconds: 0,
            quality: "high".into(),
        }
    }

    pub fn front() -> Self {
        Self {
            facing: "front".into(),
            ..Self::back()
        }
    }

    pub fn max_duration(mut self, seconds: u32) -> Self {
        self.max_duration_seconds = seconds;
        self
    }

    pub fn low_quality(mut self) -> Self {
        self.quality = "low".into();
        self
    }
}

/// A finished recording. `uri` is a `file:` URL on iOS and Android, and a `blob:` URL on web.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Video {
    pub mime_type: String,
    pub uri: String,
    pub duration_ms: u64,
    pub width: u32,
    pub height: u32,
}

/// Opens the device camera in video mode and returns the recording when the person stops.
pub async fn record_video(options: &VideoOptions) -> Result<Video, PluginError> {
    invoke("camera", "record_video", options).await
}

/// Which camera to scan with, and which symbologies to accept. An empty `types` list accepts every
/// symbology the host can read.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScanOptions {
    pub facing: String,
    pub types: Vec<String>,
}

impl ScanOptions {
    pub fn back() -> Self {
        Self {
            facing: "back".into(),
            types: Vec::new(),
        }
    }

    pub fn front() -> Self {
        Self {
            facing: "front".into(),
            types: Vec::new(),
        }
    }

    pub fn types(mut self, types: &[&str]) -> Self {
        self.types = types.iter().map(|name| (*name).to_string()).collect();
        self
    }
}

/// One barcode. `type` is a symbology such as `qr` or `ean13`. `value` is the decoded text.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Barcode {
    #[serde(rename = "type")]
    pub kind: String,
    pub value: String,
}

/// Opens the camera, takes a still, and returns the first barcode of an accepted type.
/// No barcode in that still is `not_found`.
pub async fn scan_barcode(options: &ScanOptions) -> Result<Barcode, PluginError> {
    invoke("camera", "scan_barcode", options).await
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
    async fn record_video_sends_facing_duration_and_quality() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |method, payload| {
            assert_eq!(method, "record_video");
            assert_eq!(
                payload,
                r#"{"facing":"front","max_duration_seconds":30,"quality":"low"}"#
            );
            Ok(json!({
                "mime_type": "video/mp4",
                "uri": "file:///cache/clip.mp4",
                "duration_ms": 30000,
                "width": 1920,
                "height": 1080,
            }))
        });
        let clip = record_video(&VideoOptions::front().max_duration(30).low_quality())
            .await
            .unwrap();
        assert_eq!(clip.mime_type, "video/mp4");
        assert_eq!(clip.uri, "file:///cache/clip.mp4");
        assert_eq!(clip.duration_ms, 30000);
        assert_eq!(clip.width, 1920);
        assert_eq!(clip.height, 1080);
    }

    #[tokio::test]
    async fn scan_barcode_sends_the_accepted_types() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |method, payload| {
            assert_eq!(method, "scan_barcode");
            assert_eq!(payload, r#"{"facing":"back","types":["qr","ean13"]}"#);
            Ok(json!({ "type": "qr", "value": "https://example.test/item" }))
        });
        let code = scan_barcode(&ScanOptions::back().types(&["qr", "ean13"]))
            .await
            .unwrap();
        assert_eq!(code.kind, "qr");
        assert_eq!(code.value, "https://example.test/item");
    }

    #[tokio::test]
    async fn scan_barcode_returns_not_found() {
        let _guard = MockGuard::install();
        install_mock_plugin("camera", |_method, _payload| {
            Err(("not_found".into(), "No barcode was found".into()))
        });
        let error = scan_barcode(&ScanOptions::back()).await.unwrap_err();
        assert_eq!(error.code, "not_found");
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
