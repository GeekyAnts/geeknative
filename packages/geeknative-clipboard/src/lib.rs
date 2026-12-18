//! Clipboard access for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Plain text or HTML, matching `expo-clipboard` string formats in snake_case.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StringFormat {
    #[default]
    PlainText,
    Html,
}

/// Image encoding for `get_image`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImageFormat {
    Png,
    Jpeg,
}

/// Kind of data currently on the clipboard.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContentType {
    PlainText,
    Html,
    Image,
    Url,
}

/// Pixel size of a clipboard image.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImageSize {
    pub width: u32,
    pub height: u32,
}

/// Base64 image data URL and its pixel size.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipboardImage {
    pub data: String,
    pub size: ImageSize,
}

/// Clipboard change since the previous `take_clipboard_events` call.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClipboardEvent {
    pub content_types: Vec<ContentType>,
}

/// Options for `set_string`. Omitted `expires_at` means the system keeps the text.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetStringOptions {
    #[serde(default)]
    pub input_format: StringFormat,
    #[serde(default)]
    pub is_sensitive: bool,
    #[serde(default)]
    pub local_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

impl Default for SetStringOptions {
    fn default() -> Self {
        Self {
            input_format: StringFormat::PlainText,
            is_sensitive: false,
            local_only: false,
            expires_at: None,
        }
    }
}

#[derive(Serialize)]
struct GetStringRequest {
    preferred_format: StringFormat,
}

#[derive(Serialize)]
struct SetStringRequest<'a> {
    text: &'a str,
    input_format: StringFormat,
    is_sensitive: bool,
    local_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    expires_at: Option<i64>,
}

#[derive(Serialize)]
struct GetImageRequest {
    format: ImageFormat,
    jpeg_quality: f64,
}

#[derive(Serialize)]
struct SetImageRequest<'a> {
    base64: &'a str,
    is_sensitive: bool,
}

#[derive(Serialize)]
struct SetUrlRequest<'a> {
    url: &'a str,
}

/// Reads clipboard text. `preferred_format` defaults to plain text. A denied iOS paste is empty.
pub async fn get_string(preferred_format: Option<StringFormat>) -> Result<String, PluginError> {
    invoke(
        "clipboard",
        "get_string",
        &GetStringRequest {
            preferred_format: preferred_format.unwrap_or_default(),
        },
    )
    .await
}

/// Writes `text`. `options` defaults to plain text. iOS and Android resolve `true`.
pub async fn set_string(text: &str, options: Option<SetStringOptions>) -> Result<bool, PluginError> {
    let options = options.unwrap_or_default();
    invoke(
        "clipboard",
        "set_string",
        &SetStringRequest {
            text,
            input_format: options.input_format,
            is_sensitive: options.is_sensitive,
            local_only: options.local_only,
            expires_at: options.expires_at,
        },
    )
    .await
}

/// True when the clipboard holds plain text or HTML.
pub async fn has_string() -> Result<bool, PluginError> {
    invoke("clipboard", "has_string", &serde_json::json!({})).await
}

/// Reads a clipboard image as a data URL, or `None` when there is no image.
pub async fn get_image(
    format: ImageFormat,
    jpeg_quality: Option<f64>,
) -> Result<Option<ClipboardImage>, PluginError> {
    let jpeg_quality = jpeg_quality.unwrap_or(1.0);
    if !jpeg_quality.is_finite() || !(0.0..=1.0).contains(&jpeg_quality) {
        return Err(invalid_argument("jpeg_quality must be between 0 and 1"));
    }
    invoke(
        "clipboard",
        "get_image",
        &GetImageRequest {
            format,
            jpeg_quality,
        },
    )
    .await
}

/// Writes a base64 image with no data-URL prefix. `is_sensitive` marks it on Android.
pub async fn set_image(base64: &str, is_sensitive: Option<bool>) -> Result<(), PluginError> {
    if base64.is_empty() {
        return Err(invalid_argument("image base64 must not be empty"));
    }
    invoke(
        "clipboard",
        "set_image",
        &SetImageRequest {
            base64,
            is_sensitive: is_sensitive.unwrap_or(false),
        },
    )
    .await
}

/// True when the clipboard holds an image.
pub async fn has_image() -> Result<bool, PluginError> {
    invoke("clipboard", "has_image", &serde_json::json!({})).await
}

/// Reads a clipboard URL. Android and web return `unavailable`. A denied iOS paste is `None`.
pub async fn get_url() -> Result<Option<String>, PluginError> {
    invoke("clipboard", "get_url", &serde_json::json!({})).await
}

/// Writes a URL on iOS. Android and web return `unavailable`.
pub async fn set_url(url: &str) -> Result<(), PluginError> {
    if !absolute_url(url) {
        return Err(invalid_argument("url must be an absolute URL"));
    }
    invoke("clipboard", "set_url", &SetUrlRequest { url }).await
}

/// True when the clipboard holds a URL. Android and web return `unavailable`.
pub async fn has_url() -> Result<bool, PluginError> {
    invoke("clipboard", "has_url", &serde_json::json!({})).await
}

/// Returns clipboard changes since the last call, then clears them. Web returns `unavailable`.
pub async fn take_clipboard_events() -> Result<Vec<ClipboardEvent>, PluginError> {
    invoke("clipboard", "take_clipboard_events", &serde_json::json!({})).await
}

fn invalid_argument(message: &str) -> PluginError {
    PluginError {
        sdk: "clipboard".to_string(),
        code: "invalid_argument".to_string(),
        message: message.to_string(),
        detail: None,
    }
}

fn absolute_url(url: &str) -> bool {
    let Some((scheme, rest)) = url.split_once("://") else {
        return false;
    };
    let mut chars = scheme.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphabetic()
        && chars.all(|char| char.is_ascii_alphanumeric() || char == '+' || char == '.' || char == '-')
        && !rest.is_empty()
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

    #[tokio::test]
    async fn set_string_sends_plain_text_defaults() {
        let _guard = MockGuard::install();
        install_mock_plugin("clipboard", |method, payload| {
            assert_eq!(method, "set_string");
            assert_eq!(
                payload,
                r#"{"text":"hello","input_format":"plain_text","is_sensitive":false,"local_only":false}"#
            );
            Ok(json!(true))
        });
        assert!(set_string("hello", None).await.unwrap());
    }

    #[tokio::test]
    async fn set_string_sends_html_and_platform_options() {
        let _guard = MockGuard::install();
        install_mock_plugin("clipboard", |method, payload| {
            assert_eq!(method, "set_string");
            assert_eq!(
                payload,
                r#"{"text":"<b>hi</b>","input_format":"html","is_sensitive":true,"local_only":true,"expires_at":1700000000000}"#
            );
            Ok(json!(true))
        });
        set_string(
            "<b>hi</b>",
            Some(SetStringOptions {
                input_format: StringFormat::Html,
                is_sensitive: true,
                local_only: true,
                expires_at: Some(1_700_000_000_000),
            }),
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn get_image_sends_format_and_returns_the_image() {
        let _guard = MockGuard::install();
        install_mock_plugin("clipboard", |method, payload| {
            assert_eq!(method, "get_image");
            assert_eq!(payload, r#"{"format":"jpeg","jpeg_quality":0.5}"#);
            Ok(json!({
                "data": "data:image/jpeg;base64,aGk=",
                "size": { "width": 2, "height": 3 }
            }))
        });
        let image = get_image(ImageFormat::Jpeg, Some(0.5)).await.unwrap().unwrap();
        assert_eq!(image.data, "data:image/jpeg;base64,aGk=");
        assert_eq!(image.size, ImageSize { width: 2, height: 3 });
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("clipboard", |_method, _payload| {
            Err((
                "permission_denied".into(),
                "User denied permission to access clipboard".into(),
            ))
        });
        let error = get_string(None).await.unwrap_err();
        assert_eq!(error.sdk, "clipboard");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "User denied permission to access clipboard");
    }

    #[tokio::test]
    async fn a_missing_host_is_not_installed() {
        let _guard = MockGuard::install();
        let error = has_image().await.unwrap_err();
        assert_eq!(error.sdk, "clipboard");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_an_invalid_response() {
        let _guard = MockGuard::install();
        install_mock_plugin("clipboard", |_method, _payload| Ok(json!("yes")));
        let error = set_string("hello", None).await.unwrap_err();
        assert_eq!(error.sdk, "clipboard");
        assert_eq!(error.code, "invalid_response");
    }

    #[tokio::test]
    async fn jpeg_quality_empty_image_and_a_bad_url_are_rejected_before_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("clipboard", |_method, _payload| panic!("host should not be called"));
        assert_eq!(
            get_image(ImageFormat::Png, Some(1.5)).await.unwrap_err().code,
            "invalid_argument"
        );
        assert_eq!(set_image("", None).await.unwrap_err().code, "invalid_argument");
        let error = set_url("not a url").await.unwrap_err();
        assert_eq!(error.sdk, "clipboard");
        assert_eq!(error.code, "invalid_argument");
    }
}
