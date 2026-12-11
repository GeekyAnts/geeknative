//! Resize, rotate, flip, and crop images for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! One call does the whole job. The host writes the result under the app cache directory.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// One step, applied in order. Field names are the JSON the host reads.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Action {
    Resize { width: Option<u32>, height: Option<u32> },
    Rotate { degrees: f64 },
    Flip { axis: String },
    Crop {
        origin_x: u32,
        origin_y: u32,
        width: u32,
        height: u32,
    },
}

/// How the host encodes the finished bitmap.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SaveOptions {
    pub format: String,
    pub compress: f64,
}

impl SaveOptions {
    pub fn jpeg(compress: f64) -> Self {
        Self { format: "jpeg".into(), compress }
    }

    pub fn png() -> Self {
        Self { format: "png".into(), compress: 1.0 }
    }

    pub fn webp(compress: f64) -> Self {
        Self { format: "webp".into(), compress }
    }
}

/// The file the host wrote, plus the encoded bytes.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ManipulatedImage {
    pub uri: String,
    pub width: u32,
    pub height: u32,
    pub mime_type: String,
    pub base64: String,
}

/// Loads `uri` (`file` or `data:image/...`), applies `actions`, and saves the result.
pub async fn manipulate(
    uri: &str,
    actions: &[Action],
    save: &SaveOptions,
) -> Result<ManipulatedImage, PluginError> {
    invoke(
        "image_manipulator",
        "manipulate",
        &serde_json::json!({ "uri": uri, "actions": actions, "save": save }),
    )
    .await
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

    fn image() -> serde_json::Value {
        json!({
            "uri": "file:///cache/out.jpg",
            "width": 1,
            "height": 2,
            "mime_type": "image/jpeg",
            "base64": "abc",
        })
    }

    #[tokio::test]
    async fn manipulate_sends_actions_in_order() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_manipulator", |method, payload| {
            assert_eq!(method, "manipulate");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["uri"], "file:///cache/in.jpg");
            assert_eq!(body["actions"][0]["op"], "resize");
            assert_eq!(body["actions"][0]["width"], 100);
            assert!(body["actions"][0]["height"].is_null());
            assert_eq!(body["actions"][1], json!({ "op": "rotate", "degrees": 90.0 }));
            assert_eq!(body["actions"][2], json!({ "op": "flip", "axis": "horizontal" }));
            assert_eq!(
                body["actions"][3],
                json!({ "op": "crop", "origin_x": 0, "origin_y": 0, "width": 1, "height": 1 })
            );
            assert_eq!(body["save"], json!({ "format": "jpeg", "compress": 0.8 }));
            Ok(image())
        });
        let saved = manipulate(
            "file:///cache/in.jpg",
            &[
                Action::Resize { width: Some(100), height: None },
                Action::Rotate { degrees: 90.0 },
                Action::Flip { axis: "horizontal".into() },
                Action::Crop { origin_x: 0, origin_y: 0, width: 1, height: 1 },
            ],
            &SaveOptions::jpeg(0.8),
        )
        .await
        .unwrap();
        assert_eq!(saved.uri, "file:///cache/out.jpg");
        assert_eq!(saved.width, 1);
        assert_eq!(saved.height, 2);
        assert_eq!(saved.mime_type, "image/jpeg");
        assert_eq!(saved.base64, "abc");
    }

    #[tokio::test]
    async fn png_and_webp_save_options_use_their_format_names() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_manipulator", |_method, payload| {
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert!(body["save"]["format"] == "png" || body["save"]["format"] == "webp");
            Ok(image())
        });
        manipulate("file:///a.png", &[], &SaveOptions::png()).await.unwrap();
        manipulate("file:///a.png", &[], &SaveOptions::webp(0.5)).await.unwrap();
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_manipulator", |_method, _payload| {
            Err(("invalid_crop".into(), "The crop leaves the image".into()))
        });
        let error = manipulate("file:///a.jpg", &[], &SaveOptions::jpeg(1.0)).await.unwrap_err();
        assert_eq!(error.sdk, "image_manipulator");
        assert_eq!(error.code, "invalid_crop");
        assert_eq!(error.message, "The crop leaves the image");
    }

    #[tokio::test]
    async fn manipulate_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = manipulate("file:///a.jpg", &[], &SaveOptions::png()).await.unwrap_err();
        assert_eq!(error.sdk, "image_manipulator");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn a_result_without_a_uri_is_rejected() {
        let _guard = MockGuard::install();
        install_mock_plugin("image_manipulator", |_method, _payload| Ok(json!({ "width": 1 })));
        let error = manipulate("file:///a.jpg", &[], &SaveOptions::png()).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
