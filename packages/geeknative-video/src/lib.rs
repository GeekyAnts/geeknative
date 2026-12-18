//! Video playback for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! The screen places `VideoView` from this package. That view draws the player stored here.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// What the player is doing.
///
/// `idle` means nothing is loaded. `loading` means a source was set and is not ready.
/// `readyToPlay` means enough data is buffered. `error` means the source failed.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct VideoStatus {
    pub status: String,
    pub playing: bool,
    pub current_time: f64,
    pub duration: f64,
    pub volume: f64,
    pub muted: bool,
    #[serde(rename = "loop")]
    pub looping: bool,
    pub playback_rate: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Serialize)]
struct SourceRequest<'a> {
    uri: Option<&'a str>,
}

#[derive(Serialize)]
struct SecondsRequest {
    seconds: f64,
}

/// Loads `uri`, or unloads the player when `uri` is `None`.
pub async fn replace(uri: Option<&str>) -> Result<(), PluginError> {
    invoke("video", "replace", &SourceRequest { uri }).await
}

/// Starts or resumes playback. Fails with `no_source` when nothing is loaded.
pub async fn play() -> Result<(), PluginError> {
    invoke("video", "play", &serde_json::json!({})).await
}

/// Pauses playback.
pub async fn pause() -> Result<(), PluginError> {
    invoke("video", "pause", &serde_json::json!({})).await
}

/// Seeks to the start and plays.
pub async fn replay() -> Result<(), PluginError> {
    invoke("video", "replay", &serde_json::json!({})).await
}

/// Moves the playhead by `seconds`. Negative values move backward.
pub async fn seek_by(seconds: f64) -> Result<(), PluginError> {
    invoke("video", "seek_by", &SecondsRequest { seconds }).await
}

/// Moves the playhead to `seconds` from the start.
pub async fn set_current_time(seconds: f64) -> Result<(), PluginError> {
    invoke("video", "set_current_time", &SecondsRequest { seconds }).await
}

/// Sets the volume. The host clamps it to `0.0...1.0`. Muting does not change this value.
pub async fn set_volume(volume: f64) -> Result<(), PluginError> {
    invoke("video", "set_volume", &serde_json::json!({ "volume": volume })).await
}

/// Mutes or unmutes. The stored volume stays the same.
pub async fn set_muted(muted: bool) -> Result<(), PluginError> {
    invoke("video", "set_muted", &serde_json::json!({ "muted": muted })).await
}

/// Repeats from the start when the current source ends.
pub async fn set_loop(repeating: bool) -> Result<(), PluginError> {
    invoke("video", "set_loop", &serde_json::json!({ "loop": repeating })).await
}

/// Sets the playback rate. The host clamps it to `0.0...16.0`.
pub async fn set_playback_rate(rate: f64) -> Result<(), PluginError> {
    invoke("video", "set_playback_rate", &serde_json::json!({ "rate": rate })).await
}

/// The player snapshot.
pub async fn get_status() -> Result<VideoStatus, PluginError> {
    invoke("video", "get_status", &serde_json::json!({})).await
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

    fn ready() -> serde_json::Value {
        json!({
            "status": "readyToPlay",
            "playing": true,
            "current_time": 4.0,
            "duration": 12.5,
            "volume": 0.5,
            "muted": false,
            "loop": true,
            "playback_rate": 1.25,
            "uri": "https://example.com/a.mp4"
        })
    }

    #[tokio::test]
    async fn replace_sends_the_uri_and_null_unloads() {
        let _guard = Guard::install();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let record = std::sync::Arc::clone(&seen);
        install_mock_plugin("video", move |method, payload| {
            assert_eq!(method, "replace");
            record.lock().unwrap().push(payload.to_string());
            Ok(json!(null))
        });
        replace(Some("https://example.com/a.mp4")).await.unwrap();
        replace(None).await.unwrap();
        let payloads = seen.lock().unwrap().clone();
        assert_eq!(payloads[0], r#"{"uri":"https://example.com/a.mp4"}"#);
        assert_eq!(payloads[1], r#"{"uri":null}"#);
    }

    #[tokio::test]
    async fn playback_controls_use_the_video_host() {
        let _guard = Guard::install();
        install_mock_plugin("video", |method, payload| {
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            match method {
                "play" | "pause" | "replay" => assert_eq!(body, json!({})),
                "seek_by" => assert_eq!(body["seconds"], -2.5),
                "set_current_time" => assert_eq!(body["seconds"], 3.0),
                "set_volume" => assert_eq!(body["volume"], 0.25),
                "set_muted" => assert_eq!(body["muted"], true),
                "set_loop" => assert_eq!(body["loop"], true),
                "set_playback_rate" => assert_eq!(body["rate"], 1.5),
                other => panic!("unexpected method {other}"),
            }
            Ok(json!(null))
        });
        play().await.unwrap();
        pause().await.unwrap();
        replay().await.unwrap();
        seek_by(-2.5).await.unwrap();
        set_current_time(3.0).await.unwrap();
        set_volume(0.25).await.unwrap();
        set_muted(true).await.unwrap();
        set_loop(true).await.unwrap();
        set_playback_rate(1.5).await.unwrap();
    }

    #[tokio::test]
    async fn get_status_decodes_the_player_snapshot() {
        let _guard = Guard::install();
        install_mock_plugin("video", |_method, _payload| Ok(ready()));
        let status = get_status().await.unwrap();
        assert_eq!(status.status, "readyToPlay");
        assert!(status.playing);
        assert_eq!(status.current_time, 4.0);
        assert_eq!(status.duration, 12.5);
        assert!(status.looping);
        assert_eq!(status.playback_rate, 1.25);
        assert_eq!(status.uri.as_deref(), Some("https://example.com/a.mp4"));
        assert_eq!(status.error, None);
    }

    #[tokio::test]
    async fn play_fails_when_no_host_is_installed() {
        let _guard = Guard::install();
        let error = play().await.unwrap_err();
        assert_eq!(error.sdk, "video");
        assert_eq!(error.code, "not_installed");
    }
}
