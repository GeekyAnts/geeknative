//! Text to speech for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// Options for one spoken utterance. Omitted fields keep the platform default.
///
/// `pitch` and `rate` use `1.0` as the normal voice. `volume` is `0.0` to `1.0`.
/// `use_application_audio_session` applies on iOS only.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SpeechOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pitch: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub use_application_audio_session: Option<bool>,
}

/// A voice the device can speak with. `quality` is `Default` or `Enhanced`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Voice {
    pub identifier: String,
    pub name: String,
    pub quality: String,
    pub language: String,
}

#[derive(Serialize)]
struct SpeakRequest<'a> {
    text: &'a str,
    #[serde(flatten)]
    options: &'a SpeechOptions,
}

/// Speaks `text`, queueing it behind anything already speaking.
pub async fn speak(text: &str, options: &SpeechOptions) -> Result<(), PluginError> {
    invoke("speech", "speak", &SpeakRequest { text, options }).await
}

/// Stops speech and drops the queue.
pub async fn stop() -> Result<(), PluginError> {
    invoke("speech", "stop", &serde_json::json!({})).await
}

/// Pauses the current utterance. Android returns `unavailable`.
pub async fn pause() -> Result<(), PluginError> {
    invoke("speech", "pause", &serde_json::json!({})).await
}

/// Continues a paused utterance. Android returns `unavailable`.
pub async fn resume() -> Result<(), PluginError> {
    invoke("speech", "resume", &serde_json::json!({})).await
}

/// True while an utterance is speaking or paused.
pub async fn is_speaking() -> Result<bool, PluginError> {
    invoke("speech", "is_speaking", &serde_json::json!({})).await
}

/// Voices installed on the device.
pub async fn get_voices() -> Result<Vec<Voice>, PluginError> {
    invoke("speech", "get_voices", &serde_json::json!({})).await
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
    async fn speak_sends_text_and_options() {
        let _guard = Guard::install();
        install_mock_plugin("speech", |method, payload| {
            assert_eq!(method, "speak");
            let body: serde_json::Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["text"], "Hello");
            assert_eq!(body["language"], "en-US");
            assert_eq!(body["pitch"], 1.1);
            assert_eq!(body["rate"], 0.9);
            assert_eq!(body["volume"], 0.5);
            assert_eq!(body["voice"], "Samantha");
            assert_eq!(body["use_application_audio_session"], false);
            Ok(json!(null))
        });
        speak(
            "Hello",
            &SpeechOptions {
                language: Some("en-US".into()),
                pitch: Some(1.1),
                rate: Some(0.9),
                volume: Some(0.5),
                voice: Some("Samantha".into()),
                use_application_audio_session: Some(false),
            },
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn omitted_options_stay_out_of_the_payload() {
        let _guard = Guard::install();
        install_mock_plugin("speech", |method, payload| {
            assert_eq!(method, "speak");
            assert_eq!(payload, r#"{"text":"Hi"}"#);
            Ok(json!(null))
        });
        speak("Hi", &SpeechOptions::default()).await.unwrap();
    }

    #[tokio::test]
    async fn control_methods_and_voices_use_the_speech_host() {
        let _guard = Guard::install();
        install_mock_plugin("speech", |method, payload| {
            assert_eq!(payload, "{}");
            Ok(match method {
                "stop" | "pause" | "resume" => json!(null),
                "is_speaking" => json!(true),
                "get_voices" => json!([{
                    "identifier": "samantha",
                    "name": "Samantha",
                    "quality": "Enhanced",
                    "language": "en-US"
                }]),
                other => panic!("unexpected method {other}"),
            })
        });
        stop().await.unwrap();
        pause().await.unwrap();
        resume().await.unwrap();
        assert!(is_speaking().await.unwrap());
        let voices = get_voices().await.unwrap();
        assert_eq!(voices.len(), 1);
        assert_eq!(voices[0].identifier, "samantha");
        assert_eq!(voices[0].quality, "Enhanced");
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = Guard::install();
        install_mock_plugin("speech", |_method, _payload| {
            Err(("unavailable".into(), "pause is not available on Android".into()))
        });
        let error = pause().await.unwrap_err();
        assert_eq!(error.sdk, "speech");
        assert_eq!(error.code, "unavailable");
        assert_eq!(error.message, "pause is not available on Android");
    }

    #[tokio::test]
    async fn speak_fails_when_no_host_is_installed() {
        let _guard = Guard::install();
        let error = speak("Hi", &SpeechOptions::default()).await.unwrap_err();
        assert_eq!(error.sdk, "speech");
        assert_eq!(error.code, "not_installed");
    }
}
