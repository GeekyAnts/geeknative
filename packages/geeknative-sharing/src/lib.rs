//! Share sheet for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! The host opens the system share sheet.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Popover rectangle for the iOS share sheet. Missing edges use the host default.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ShareAnchor {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
}

/// Extra share-sheet options. Every field is optional.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ShareOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uti: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dialog_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anchor: Option<ShareAnchor>,
}

#[derive(Serialize)]
struct ShareRequest<'a> {
    url: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    mime_type: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    uti: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    dialog_title: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    anchor: Option<&'a ShareAnchor>,
}

/// True when this host can open a share sheet.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("sharing", "is_available", &serde_json::json!({})).await
}

/// Opens the share sheet for a local file URL.
pub async fn share(url: &str, options: &ShareOptions) -> Result<(), PluginError> {
    if url.is_empty() {
        return Err(invalid("share needs a url"));
    }
    invoke(
        "sharing",
        "share",
        &ShareRequest {
            url,
            mime_type: options.mime_type.as_deref(),
            uti: options.uti.as_deref(),
            dialog_title: options.dialog_title.as_deref(),
            anchor: options.anchor.as_ref(),
        },
    )
    .await
}

fn invalid(message: &str) -> PluginError {
    PluginError {
        sdk: "sharing".into(),
        code: "invalid_payload".into(),
        message: message.into(),
        detail: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct Guard;
    impl Guard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }
    impl Drop for Guard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    #[tokio::test]
    async fn share_sends_the_url_and_options() {
        let _guard = Guard::install();
        install_mock_plugin("sharing", |method, payload| {
            assert_eq!(method, "share");
            assert_eq!(
                payload,
                r#"{"url":"file:///tmp/note.txt","mime_type":"image/jpeg","uti":"public.jpeg","dialog_title":"Share image","anchor":{"x":10.0,"y":20.0,"width":30.0,"height":40.0}}"#
            );
            Ok(json!(null))
        });
        share(
            "file:///tmp/note.txt",
            &ShareOptions {
                mime_type: Some("image/jpeg".into()),
                uti: Some("public.jpeg".into()),
                dialog_title: Some("Share image".into()),
                anchor: Some(ShareAnchor {
                    x: Some(10.0),
                    y: Some(20.0),
                    width: Some(30.0),
                    height: Some(40.0),
                }),
            },
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn share_omits_empty_options() {
        let _guard = Guard::install();
        install_mock_plugin("sharing", |method, payload| {
            assert_eq!(method, "share");
            assert_eq!(payload, r#"{"url":"file:///tmp/note.txt"}"#);
            Ok(json!(null))
        });
        share("file:///tmp/note.txt", &ShareOptions::default()).await.unwrap();
    }

    #[tokio::test]
    async fn is_available_uses_the_sharing_host() {
        let _guard = Guard::install();
        install_mock_plugin("sharing", |method, payload| {
            assert_eq!(method, "is_available");
            assert_eq!(payload, "{}");
            Ok(json!(true))
        });
        assert!(is_available().await.unwrap());
    }

    #[tokio::test]
    async fn share_returns_the_host_error() {
        let _guard = Guard::install();
        install_mock_plugin("sharing", |_method, _payload| {
            Err((
                "permission_denied".into(),
                "You don't have access to the provided file".into(),
            ))
        });
        let error = share("file:///tmp/note.txt", &ShareOptions::default())
            .await
            .unwrap_err();
        assert_eq!(error.sdk, "sharing");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "You don't have access to the provided file");
    }

    #[tokio::test]
    async fn share_rejects_an_empty_url_before_the_host() {
        let _guard = Guard::install();
        install_mock_plugin("sharing", |_method, _payload| panic!("host should not be called"));
        let error = share("", &ShareOptions::default()).await.unwrap_err();
        assert_eq!(error.sdk, "sharing");
        assert_eq!(error.code, "invalid_payload");
        assert_eq!(error.message, "share needs a url");
    }

    #[tokio::test]
    async fn share_fails_when_no_host_is_installed() {
        let _guard = Guard::install();
        let error = share("file:///tmp/note.txt", &ShareOptions::default())
            .await
            .unwrap_err();
        assert_eq!(error.sdk, "sharing");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn share_rejects_a_response_that_is_not_empty() {
        let _guard = Guard::install();
        install_mock_plugin("sharing", |_method, _payload| Ok(json!("shared")));
        let error = share("file:///tmp/note.txt", &ShareOptions::default())
            .await
            .unwrap_err();
        assert_eq!(error.sdk, "sharing");
        assert_eq!(error.code, "invalid_response");
    }
}
