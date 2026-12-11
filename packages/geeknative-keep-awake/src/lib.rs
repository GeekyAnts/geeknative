//! Keep the screen awake for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde_json::json;

/// Tag used when `activate` and `deactivate` are called without one.
pub const DEFAULT_TAG: &str = "geeknative-keep-awake";

/// Whether this platform can keep the screen awake. A browser without the Wake Lock API is false.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("keep_awake", "is_available", &json!({})).await
}

/// Holds the screen awake until `deactivate` is called with the same tag.
///
/// `tag` defaults to [`DEFAULT_TAG`]. The screen sleeps again only after every active tag is released.
pub async fn activate(tag: Option<&str>) -> Result<(), PluginError> {
    invoke("keep_awake", "activate", &json!({ "tag": keep_awake_tag(tag)? })).await
}

/// Releases one tag. Releasing a tag that is not active fails with `tag_not_active`.
pub async fn deactivate(tag: Option<&str>) -> Result<(), PluginError> {
    invoke("keep_awake", "deactivate", &json!({ "tag": keep_awake_tag(tag)? })).await
}

fn keep_awake_tag(tag: Option<&str>) -> Result<String, PluginError> {
    let value = tag.unwrap_or(DEFAULT_TAG);
    if value.is_empty() {
        return Err(PluginError {
            sdk: "keep_awake".into(),
            code: "invalid_argument".into(),
            message: "keep awake tag must not be empty".into(),
            detail: None,
        });
    }
    Ok(value.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    #[tokio::test]
    async fn activate_sends_the_default_tag() {
        install_mock_plugin("keep_awake", |method, payload| {
            assert_eq!(method, "activate");
            assert_eq!(payload, r#"{"tag":"geeknative-keep-awake"}"#);
            Ok(json!(null))
        });
        activate(None).await.unwrap();
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn deactivate_sends_a_custom_tag() {
        install_mock_plugin("keep_awake", |method, payload| {
            assert_eq!(method, "deactivate");
            assert_eq!(payload, r#"{"tag":"video"}"#);
            Ok(json!(null))
        });
        deactivate(Some("video")).await.unwrap();
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn is_available_reads_the_host() {
        install_mock_plugin("keep_awake", |method, payload| {
            assert_eq!(method, "is_available");
            assert_eq!(payload, "{}");
            Ok(json!(true))
        });
        assert!(is_available().await.unwrap());
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn an_empty_tag_is_rejected_before_the_host() {
        let error = activate(Some("")).await.unwrap_err();
        assert_eq!(error.sdk, "keep_awake");
        assert_eq!(error.code, "invalid_argument");
        assert_eq!(deactivate(Some("")).await.unwrap_err().code, "invalid_argument");
    }

    #[tokio::test]
    async fn a_missing_tag_stays_a_plugin_error() {
        install_mock_plugin("keep_awake", |_method, _payload| {
            Err(("tag_not_active".into(), "There is no active keep awake with tag 'video'".into()))
        });
        let error = deactivate(Some("video")).await.unwrap_err();
        assert_eq!(error.code, "tag_not_active");
        clear_mock_plugins();
    }
}
