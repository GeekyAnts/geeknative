//! Screen capture protection and screenshot detection for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Screenshots taken since the last read.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScreenshotEvents {
    pub count: u32,
}

/// True on iOS and Android. False on web, which cannot block a screenshot.
pub async fn is_available() -> Result<bool, PluginError> {
    invoke("screen_capture", "is_available", &serde_json::json!({})).await
}

/// Blocks screenshots and screen recording until every active key is allowed.
///
/// `key` defaults to `"default"`. A second key stays blocked after the first key is allowed.
/// On Android this sets `FLAG_SECURE`, which also blocks `android.media.projection` and blanks
/// the app in the recents list. On iOS the host hides the window from capture.
pub async fn prevent_screen_capture(key: Option<&str>) -> Result<(), PluginError> {
    invoke(
        "screen_capture",
        "prevent_screen_capture",
        &serde_json::json!({ "key": capture_key(key)? }),
    )
    .await
}

/// Drops one key. Capture stays blocked while any other key is still active.
///
/// Allowing a key that was never prevented does nothing.
pub async fn allow_screen_capture(key: Option<&str>) -> Result<(), PluginError> {
    invoke(
        "screen_capture",
        "allow_screen_capture",
        &serde_json::json!({ "key": capture_key(key)? }),
    )
    .await
}

/// Whether at least one key is still blocking capture.
pub async fn is_screen_capture_prevented() -> Result<bool, PluginError> {
    invoke(
        "screen_capture",
        "is_screen_capture_prevented",
        &serde_json::json!({}),
    )
    .await
}

/// Whether the screen is being recorded or mirrored. iOS reads the system capture flag.
/// Android has no equivalent query, so the host returns false there.
pub async fn is_screen_captured() -> Result<bool, PluginError> {
    invoke(
        "screen_capture",
        "is_screen_captured",
        &serde_json::json!({}),
    )
    .await
}

/// Permission for screenshot detection: `granted` or `denied`.
///
/// iOS is always `granted`. Android 14 and later is `granted` when `DETECT_SCREEN_CAPTURE`
/// is on the manifest. Older Android needs a photo permission the app already holds.
pub async fn get_permission() -> Result<String, PluginError> {
    invoke("screen_capture", "get_permission", &serde_json::json!({})).await
}

/// Same status as [`get_permission`]. The host does not present a permission dialog.
pub async fn request_permission() -> Result<String, PluginError> {
    invoke(
        "screen_capture",
        "request_permission",
        &serde_json::json!({}),
    )
    .await
}

/// Starts counting screenshots taken while this app is in front.
pub async fn enable_screenshot_detection() -> Result<(), PluginError> {
    invoke(
        "screen_capture",
        "enable_screenshot_detection",
        &serde_json::json!({}),
    )
    .await
}

/// Stops counting screenshots. Events already counted stay until [`take_screenshot_events`].
pub async fn disable_screenshot_detection() -> Result<(), PluginError> {
    invoke(
        "screen_capture",
        "disable_screenshot_detection",
        &serde_json::json!({}),
    )
    .await
}

/// Returns how many screenshots were counted since the last call, then clears that count.
///
/// This package has no listeners. Call this when the app needs the count.
pub async fn take_screenshot_events() -> Result<ScreenshotEvents, PluginError> {
    invoke(
        "screen_capture",
        "take_screenshot_events",
        &serde_json::json!({}),
    )
    .await
}

/// Covers the app in the iOS app switcher. `blur_intensity` is from `0` to `1` and defaults to `0.5`.
///
/// Android already blanks the recents snapshot when capture is prevented. This call still
/// marks switcher protection on, and it sets `FLAG_SECURE` even when no capture key is active.
pub async fn enable_app_switcher_protection(
    blur_intensity: Option<f64>,
) -> Result<(), PluginError> {
    invoke(
        "screen_capture",
        "enable_app_switcher_protection",
        &serde_json::json!({ "blur_intensity": require_blur(blur_intensity)? }),
    )
    .await
}

/// Removes the app-switcher cover. Capture keys are left as they are.
pub async fn disable_app_switcher_protection() -> Result<(), PluginError> {
    invoke(
        "screen_capture",
        "disable_app_switcher_protection",
        &serde_json::json!({}),
    )
    .await
}

fn capture_key(key: Option<&str>) -> Result<String, PluginError> {
    let value = key.unwrap_or("default");
    if value.is_empty() {
        return Err(plugin_error(
            "invalid_payload",
            "screen capture key must not be empty",
        ));
    }
    Ok(value.to_string())
}

fn require_blur(value: Option<f64>) -> Result<f64, PluginError> {
    let intensity = value.unwrap_or(0.5);
    if !intensity.is_finite() || !(0.0..=1.0).contains(&intensity) {
        return Err(plugin_error(
            "invalid_argument",
            "blur intensity must be a number between 0 and 1",
        ));
    }
    Ok(intensity)
}

fn plugin_error(code: &str, message: &str) -> PluginError {
    PluginError {
        sdk: "screen_capture".to_string(),
        code: code.to_string(),
        message: message.to_string(),
        detail: None,
    }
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

    #[tokio::test]
    async fn prevent_and_allow_send_the_key() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |method, payload| {
            match method {
                "prevent_screen_capture" => assert_eq!(payload, r#"{"key":"checkout"}"#),
                "allow_screen_capture" => assert_eq!(payload, r#"{"key":"default"}"#),
                other => panic!("unexpected method {other}"),
            }
            Ok(json!(null))
        });
        prevent_screen_capture(Some("checkout")).await.unwrap();
        allow_screen_capture(None).await.unwrap();
    }

    #[tokio::test]
    async fn queries_call_the_screen_capture_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |method, payload| {
            assert_eq!(payload, "{}");
            Ok(match method {
                "is_available" => json!(true),
                "is_screen_capture_prevented" => json!(true),
                "is_screen_captured" => json!(false),
                "get_permission" => json!("granted"),
                "request_permission" => json!("denied"),
                other => panic!("unexpected method {other}"),
            })
        });
        assert!(is_available().await.unwrap());
        assert!(is_screen_capture_prevented().await.unwrap());
        assert!(!is_screen_captured().await.unwrap());
        assert_eq!(get_permission().await.unwrap(), "granted");
        assert_eq!(request_permission().await.unwrap(), "denied");
    }

    #[tokio::test]
    async fn screenshot_detection_calls_the_host_and_reads_the_count() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |method, payload| {
            assert_eq!(payload, "{}");
            match method {
                "enable_screenshot_detection" | "disable_screenshot_detection" => Ok(json!(null)),
                "take_screenshot_events" => Ok(json!({ "count": 2 })),
                other => panic!("unexpected method {other}"),
            }
        });
        enable_screenshot_detection().await.unwrap();
        disable_screenshot_detection().await.unwrap();
        assert_eq!(take_screenshot_events().await.unwrap().count, 2);
    }

    #[tokio::test]
    async fn app_switcher_protection_sends_the_blur() {
        let _guard = MockGuard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("screen_capture", move |method, payload| {
            record.lock().unwrap().push(format!("{method} {payload}"));
            Ok(json!(null))
        });
        enable_app_switcher_protection(None).await.unwrap();
        enable_app_switcher_protection(Some(0.25)).await.unwrap();
        disable_app_switcher_protection().await.unwrap();
        assert_eq!(
            seen.lock().unwrap().as_slice(),
            [
                r#"enable_app_switcher_protection {"blur_intensity":0.5}"#,
                r#"enable_app_switcher_protection {"blur_intensity":0.25}"#,
                "disable_app_switcher_protection {}",
            ]
        );
    }

    #[tokio::test]
    async fn empty_key_is_rejected_before_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |_method, _payload| {
            panic!("the host should not be called");
        });
        let error = prevent_screen_capture(Some("")).await.unwrap_err();
        assert_eq!(error.sdk, "screen_capture");
        assert_eq!(error.code, "invalid_payload");
        assert_eq!(error.message, "screen capture key must not be empty");
    }

    #[tokio::test]
    async fn blur_outside_the_range_is_rejected_before_the_host() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |_method, _payload| {
            panic!("the host should not be called");
        });
        let error = enable_app_switcher_protection(Some(1.5)).await.unwrap_err();
        assert_eq!(error.code, "invalid_argument");
        assert_eq!(error.message, "blur intensity must be a number between 0 and 1");
    }

    #[tokio::test]
    async fn prevent_returns_the_host_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |_method, _payload| {
            Err((
                "screen_capture_unavailable".into(),
                "The host Context is not an Activity".into(),
            ))
        });
        let error = prevent_screen_capture(Some("checkout")).await.unwrap_err();
        assert_eq!(error.sdk, "screen_capture");
        assert_eq!(error.code, "screen_capture_unavailable");
        assert_eq!(error.message, "The host Context is not an Activity");
    }

    #[tokio::test]
    async fn is_available_fails_when_no_host_is_installed() {
        let _guard = MockGuard::install();
        let error = is_available().await.unwrap_err();
        assert_eq!(error.sdk, "screen_capture");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn take_screenshot_events_rejects_a_count_that_is_missing() {
        let _guard = MockGuard::install();
        install_mock_plugin("screen_capture", |_method, _payload| Ok(json!({})));
        let error = take_screenshot_events().await.unwrap_err();
        assert_eq!(error.code, "invalid_response");
    }
}
