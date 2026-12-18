//! SMS composer for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! The host opens the system composer. It does not send the message itself.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// A file attached to the composer. All three fields are required.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SmsAttachment {
    pub uri: String,
    pub mime_type: String,
    pub filename: String,
}

/// Extra composer options. Android uses the first attachment. iOS uses every attachment.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SmsOptions {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<SmsAttachment>,
}

/// What the person did in the composer. Android is always `unknown`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SmsResponse {
    pub result: String,
}

#[derive(Serialize)]
struct SendRequest<'a> {
    addresses: &'a [String],
    message: &'a str,
    #[serde(skip_serializing_if = "attachments_empty")]
    attachments: &'a [SmsAttachment],
}

fn attachments_empty(attachments: &&[SmsAttachment]) -> bool {
    attachments.is_empty()
}

/// True when this device can open an SMS composer.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("sms", "is_available", &serde_json::json!({})).await
}

/// Opens the SMS composer with `addresses` and `message`. Does not send on its own.
pub async fn send_sms(
    addresses: &[String],
    message: &str,
    options: &SmsOptions,
) -> Result<SmsResponse, PluginError> {
    if addresses.is_empty() || addresses.iter().any(|address| address.is_empty()) {
        return Err(invalid("send_sms needs at least one address"));
    }
    for attachment in &options.attachments {
        if attachment.uri.is_empty() || attachment.mime_type.is_empty() || attachment.filename.is_empty() {
            return Err(invalid("an attachment needs a uri, mime_type, and filename"));
        }
    }
    invoke(
        "sms",
        "send_sms",
        &SendRequest {
            addresses,
            message,
            attachments: &options.attachments,
        },
    )
    .await
}

fn invalid(message: &str) -> PluginError {
    PluginError {
        sdk: "sms".into(),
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
    async fn send_sms_includes_addresses_message_and_attachment() {
        let _guard = Guard::install();
        install_mock_plugin("sms", |method, payload| {
            assert_eq!(method, "send_sms");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["addresses"], json!(["555", "666"]));
            assert_eq!(body["message"], "Hello");
            assert_eq!(body["attachments"][0]["mime_type"], "image/png");
            assert_eq!(body["attachments"][0]["filename"], "shot.png");
            Ok(json!({ "result": "unknown" }))
        });
        let response = send_sms(
            &["555".into(), "666".into()],
            "Hello",
            &SmsOptions {
                attachments: vec![SmsAttachment {
                    uri: "file:///shot.png".into(),
                    mime_type: "image/png".into(),
                    filename: "shot.png".into(),
                }],
            },
        )
        .await
        .unwrap();
        assert_eq!(response.result, "unknown");
    }

    #[tokio::test]
    async fn send_sms_omits_an_empty_attachment_list() {
        let _guard = Guard::install();
        install_mock_plugin("sms", |_method, payload| {
            assert_eq!(payload, r#"{"addresses":["555"],"message":"Hi"}"#);
            Ok(json!({ "result": "sent" }))
        });
        let response = send_sms(&["555".into()], "Hi", &SmsOptions::default()).await.unwrap();
        assert_eq!(response.result, "sent");
    }

    #[tokio::test]
    async fn send_sms_rejects_an_empty_address_list_before_the_host() {
        let _guard = Guard::install();
        let error = send_sms(&[], "Hi", &SmsOptions::default()).await.unwrap_err();
        assert_eq!(error.code, "invalid_payload");
        assert_eq!(error.sdk, "sms");
    }

    #[tokio::test]
    async fn send_sms_rejects_a_blank_address() {
        let _guard = Guard::install();
        let error = send_sms(&["".into()], "Hi", &SmsOptions::default()).await.unwrap_err();
        assert_eq!(error.message, "send_sms needs at least one address");
    }

    #[tokio::test]
    async fn send_sms_rejects_an_incomplete_attachment() {
        let _guard = Guard::install();
        let error = send_sms(
            &["555".into()],
            "Hi",
            &SmsOptions {
                attachments: vec![SmsAttachment {
                    uri: "file:///shot.png".into(),
                    mime_type: "image/png".into(),
                    filename: "".into(),
                }],
            },
        )
        .await
        .unwrap_err();
        assert_eq!(error.message, "an attachment needs a uri, mime_type, and filename");
    }

    #[tokio::test]
    async fn is_available_uses_the_sms_host() {
        let _guard = Guard::install();
        install_mock_plugin("sms", |method, payload| {
            assert_eq!(method, "is_available");
            assert_eq!(payload, "{}");
            Ok(json!(false))
        });
        assert!(!is_available().await.unwrap());
    }

    #[tokio::test]
    async fn send_sms_fails_when_no_host_is_installed() {
        let _guard = Guard::install();
        let error = send_sms(&["555".into()], "Hi", &SmsOptions::default()).await.unwrap_err();
        assert_eq!(error.code, "not_installed");
    }
}
