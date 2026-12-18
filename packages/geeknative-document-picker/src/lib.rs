//! System document picker for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! The host opens the platform file picker. A screen reads the returned `uri`.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// What the system document picker should offer.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PickOptions {
    pub types: Vec<String>,
    pub multiple: bool,
    pub copy_to_cache: bool,
}

impl PickOptions {
    /// One file of any type, copied into the app cache.
    pub fn any() -> Self {
        Self {
            types: Vec::new(),
            multiple: false,
            copy_to_cache: true,
        }
    }

    /// One file whose type is in `types`. A type is a MIME type (`application/pdf`) or an extension (`.pdf`).
    pub fn of(types: impl IntoIterator<Item = impl Into<String>>) -> Self {
        Self {
            types: types.into_iter().map(Into::into).collect(),
            multiple: false,
            copy_to_cache: true,
        }
    }
}

/// One file the person picked.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DocumentAsset {
    pub uri: String,
    pub name: String,
    pub mime_type: String,
    pub size: Option<u64>,
}

/// A finished pick. Cancel leaves `assets` empty. A failure is a [`PluginError`], not this value.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PickResult {
    pub canceled: bool,
    pub assets: Vec<DocumentAsset>,
}

/// Opens the system document picker. A dismiss is `canceled: true` and an empty `assets` list.
pub async fn pick(options: &PickOptions) -> Result<PickResult, PluginError> {
    invoke("document_picker", "pick", options).await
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

    fn picked() -> serde_json::Value {
        json!({
            "canceled": false,
            "assets": [{
                "uri": "file:///cache/notes.pdf",
                "name": "notes.pdf",
                "mime_type": "application/pdf",
                "size": 128
            }]
        })
    }

    #[tokio::test]
    async fn pick_sends_any_file_options() {
        let _guard = MockGuard::install();
        install_mock_plugin("document_picker", |method, payload| {
            assert_eq!(method, "pick");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["types"], json!([]));
            assert_eq!(body["multiple"], false);
            assert_eq!(body["copy_to_cache"], true);
            Ok(picked())
        });
        let result = pick(&PickOptions::any()).await.unwrap();
        assert!(!result.canceled);
        assert_eq!(result.assets[0].name, "notes.pdf");
        assert_eq!(result.assets[0].size, Some(128));
    }

    #[tokio::test]
    async fn pick_sends_a_type_filter_and_multiple() {
        let _guard = MockGuard::install();
        install_mock_plugin("document_picker", |method, payload| {
            assert_eq!(method, "pick");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["types"], json!(["application/pdf", ".txt"]));
            assert_eq!(body["multiple"], true);
            Ok(picked())
        });
        let mut options = PickOptions::of(["application/pdf", ".txt"]);
        options.multiple = true;
        let result = pick(&options).await.unwrap();
        assert_eq!(result.assets[0].mime_type, "application/pdf");
    }

    #[tokio::test]
    async fn a_dismissed_picker_is_canceled_with_no_assets() {
        let _guard = MockGuard::install();
        install_mock_plugin("document_picker", |_method, _payload| {
            Ok(json!({ "canceled": true, "assets": [] }))
        });
        let result = pick(&PickOptions::any()).await.unwrap();
        assert!(result.canceled);
        assert!(result.assets.is_empty());
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("document_picker", |_method, _payload| {
            Err(("unavailable".into(), "No document picker is available".into()))
        });
        let error = pick(&PickOptions::any()).await.unwrap_err();
        assert_eq!(error.sdk, "document_picker");
        assert_eq!(error.code, "unavailable");
    }

    #[tokio::test]
    async fn pick_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = pick(&PickOptions::any()).await.unwrap_err();
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn an_asset_without_a_uri_is_rejected() {
        let _guard = MockGuard::install();
        install_mock_plugin("document_picker", |_method, _payload| {
            Ok(json!({
                "canceled": false,
                "assets": [{ "name": "notes.pdf", "mime_type": "application/pdf" }],
            }))
        });
        let error = pick(&PickOptions::any()).await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
