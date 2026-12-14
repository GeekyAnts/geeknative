//! Audio playback and recording for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use std::collections::BTreeMap;

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// How this app's audio shares the output with other apps.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InterruptionMode {
    MixWithOthers,
    DoNotMix,
    DoNotMixPersistent,
    DuckOthers,
}

/// Partial audio session. Omitted fields keep the previous value.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioMode {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allows_background_recording: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allows_recording: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub interruption_mode: Option<InterruptionMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub interruption_mode_android: Option<InterruptionMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plays_in_silent_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub should_play_in_background: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub should_route_through_earpiece: Option<bool>,
}

/// CORS mode for a web audio element.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CrossOrigin {
    Anonymous,
    UseCredentials,
}

/// Pitch correction used when the playback rate changes. iOS applies it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PitchCorrectionQuality {
    Low,
    Medium,
    High,
}

/// Options for a new player. Omitted fields use the host default.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AudioPlayerOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allows_external_playback: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cross_origin: Option<CrossOrigin>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_first: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep_audio_session_active: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred_forward_buffer_duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub update_interval: Option<u32>,
}

/// A URI, or a descriptor. A bare number or an `asset_id` without `uri` is rejected by the host.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AudioSource {
    Uri(String),
    Descriptor(AudioSourceDescriptor),
}

/// Remote or file audio, with optional request headers.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioSourceDescriptor {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub headers: Option<BTreeMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<i64>,
}

/// Lock screen title, artist, album, and artwork.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artwork_url: Option<String>,
}

/// Which lock screen controls to show.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioLockScreenOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_live_stream: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_next_track: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_previous_track: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_seek_backward: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_seek_forward: Option<bool>,
}

/// `granted`, `denied`, or `undetermined`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionStatus {
    Granted,
    Denied,
    Undetermined,
}

/// `"never"` or a unix timestamp in milliseconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PermissionExpiration {
    Timestamp(f64),
    Never(String),
}

/// Result of a recording or notification permission call.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PermissionResponse {
    pub granted: bool,
    pub status: PermissionStatus,
    pub can_ask_again: bool,
    pub expires: PermissionExpiration,
}

/// Id of a player, playlist, recorder, or stream.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioHandle {
    pub id: String,
}

/// Playback snapshot. `mute` is the expo status field. `did_just_finish` is true once, then cleared.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioStatus {
    pub id: String,
    pub current_time: f64,
    pub duration: f64,
    pub playing: bool,
    #[serde(rename = "loop")]
    pub loop_: bool,
    pub mute: bool,
    pub playback_rate: f64,
    pub should_correct_pitch: bool,
    pub is_loaded: bool,
    pub is_buffering: bool,
    pub is_live: bool,
    pub current_offset_from_live: Option<f64>,
    pub did_just_finish: bool,
    pub error: Option<String>,
    pub playback_state: String,
    pub time_control_status: String,
    pub reason_for_waiting_to_play: String,
    #[serde(default)]
    pub media_services_did_reset: bool,
}

/// One PCM channel. Frame values are from -1.0 to 1.0.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioSampleChannel {
    pub frames: Vec<f64>,
}

/// Waveform captured for `player_take_samples`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioSample {
    pub timestamp: f64,
    pub channels: Vec<AudioSampleChannel>,
}

/// Playlist repeat mode.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaylistLoopMode {
    None,
    Single,
    All,
}

/// Options for a new playlist.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct AudioPlaylistOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<AudioSource>>,
    #[serde(default, rename = "loop", skip_serializing_if = "Option::is_none")]
    pub loop_mode: Option<PlaylistLoopMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cross_origin: Option<CrossOrigin>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub update_interval: Option<u32>,
}

/// Playlist snapshot. `muted` matches expo's playlist status field.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioPlaylistStatus {
    pub id: String,
    pub current_index: i64,
    pub current_time: f64,
    pub duration: f64,
    pub playing: bool,
    #[serde(rename = "loop")]
    pub loop_mode: PlaylistLoopMode,
    pub muted: bool,
    pub playback_rate: f64,
    pub volume: f64,
    pub is_loaded: bool,
    pub is_buffering: bool,
    pub did_just_finish: bool,
    pub track_count: u32,
}

/// A track change since the previous `playlist_take_events` call.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlaylistTrackChange {
    pub current_index: i64,
    pub previous_index: i64,
}

/// Where a recording file is stored.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordingDirectory {
    Cache,
    Document,
}

/// Android audio encoder.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AndroidAudioEncoder {
    Default,
    AmrNb,
    AmrWb,
    Aac,
    HeAac,
    AacEld,
}

/// Android container format.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AndroidOutputFormat {
    Default,
    #[serde(rename = "3gp")]
    ThreeGp,
    Mpeg4,
    Amrnb,
    Amrwb,
    AacAdts,
    Mpeg2ts,
    Webm,
}

/// Android recording input route.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordingSource {
    Camcorder,
    Default,
    Mic,
    RemoteSubmix,
    Unprocessed,
    VoiceCommunication,
    VoicePerformance,
    VoiceRecognition,
}

/// Named recording quality. Hosts also accept the expo integers 0, 32, 64, 96, and 127.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioQualityName {
    Min,
    Low,
    Medium,
    High,
    Max,
}

/// iOS audio quality as a name or a raw value.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AudioQuality {
    Name(AudioQualityName),
    Value(i32),
}

/// iOS bit rate strategy.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BitRateStrategy {
    Constant,
    LongTermAverage,
    VariableConstrained,
    Variable,
}

/// iOS format fourcc, or one of the two integer format ids.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum IosOutputFormat {
    Name(String),
    Code(i64),
}

/// Android recording options.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordingOptionsAndroid {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_encoder: Option<AndroidAudioEncoder>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_format: Option<AndroidOutputFormat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_source: Option<RecordingSource>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_file_size: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extension: Option<String>,
}

/// iOS recording options.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordingOptionsIos {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_quality: Option<AudioQuality>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bit_rate_strategy: Option<BitRateStrategy>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_format: Option<IosOutputFormat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bit_depth_hint: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub linear_pcm_bit_depth: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub linear_pcm_is_big_endian: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub linear_pcm_is_float: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extension: Option<String>,
}

/// Web recording options. Passed to `MediaRecorder`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordingOptionsWeb {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bits_per_second: Option<i32>,
}

/// Recording configuration. Every field is optional so prepare can send a partial update.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RecordingOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extension: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number_of_channels: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bit_rate: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_metering_enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub directory: Option<RecordingDirectory>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub android: Option<RecordingOptionsAndroid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ios: Option<RecordingOptionsIos>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web: Option<RecordingOptionsWeb>,
}

impl RecordingOptions {
    /// `RecordingPresets.HIGH_QUALITY`.
    pub fn high_quality() -> Self {
        Self {
            extension: Some(".m4a".to_string()),
            sample_rate: Some(44100),
            number_of_channels: Some(2),
            bit_rate: Some(128000),
            android: Some(RecordingOptionsAndroid {
                output_format: Some(AndroidOutputFormat::Mpeg4),
                audio_encoder: Some(AndroidAudioEncoder::Aac),
                ..RecordingOptionsAndroid::default()
            }),
            ios: Some(RecordingOptionsIos {
                output_format: Some(IosOutputFormat::Name("aac ".to_string())),
                audio_quality: Some(AudioQuality::Value(127)),
                linear_pcm_bit_depth: Some(16),
                linear_pcm_is_big_endian: Some(false),
                linear_pcm_is_float: Some(false),
                ..RecordingOptionsIos::default()
            }),
            web: Some(RecordingOptionsWeb {
                mime_type: Some("audio/webm".to_string()),
                bits_per_second: Some(128000),
            }),
            ..Self::default()
        }
    }

    /// `RecordingPresets.LOW_QUALITY`.
    pub fn low_quality() -> Self {
        Self {
            extension: Some(".m4a".to_string()),
            sample_rate: Some(44100),
            number_of_channels: Some(2),
            bit_rate: Some(64000),
            android: Some(RecordingOptionsAndroid {
                extension: Some(".3gp".to_string()),
                output_format: Some(AndroidOutputFormat::ThreeGp),
                audio_encoder: Some(AndroidAudioEncoder::AmrNb),
                ..RecordingOptionsAndroid::default()
            }),
            ios: Some(RecordingOptionsIos {
                audio_quality: Some(AudioQuality::Value(0)),
                output_format: Some(IosOutputFormat::Name("aac ".to_string())),
                linear_pcm_bit_depth: Some(16),
                linear_pcm_is_big_endian: Some(false),
                linear_pcm_is_float: Some(false),
                ..RecordingOptionsIos::default()
            }),
            web: Some(RecordingOptionsWeb {
                mime_type: Some("audio/webm".to_string()),
                bits_per_second: Some(128000),
            }),
            ..Self::default()
        }
    }
}

/// `HIGH_QUALITY`, matching `RecordingPresets.HIGH_QUALITY`.
pub fn high_quality() -> RecordingOptions {
    RecordingOptions::high_quality()
}

/// `LOW_QUALITY`, matching `RecordingPresets.LOW_QUALITY`.
pub fn low_quality() -> RecordingOptions {
    RecordingOptions::low_quality()
}

/// Recorder snapshot from `getStatus`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RecorderState {
    pub can_record: bool,
    pub duration_millis: f64,
    pub file_size: i64,
    pub is_recording: bool,
    pub media_services_did_reset: bool,
    #[serde(default)]
    pub metering: Option<f64>,
    pub url: Option<String>,
}

/// A microphone or other recording input.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordingInput {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub uid: String,
}

/// PCM encoding for an audio stream.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioStreamEncoding {
    Float32,
    Int16,
}

/// Options for a new microphone stream. The buffer callback is `stream_take_buffers`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioStreamOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channels: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<AudioStreamEncoding>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<u32>,
}

/// Where a stream file recording is written, and whether it is WAV or raw PCM.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioStreamFileRecordingOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub directory: Option<RecordingDirectory>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<StreamFileFormat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uri: Option<String>,
}

/// Container for a stream file recording.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamFileFormat {
    Wav,
    Pcm,
}

/// File opened by `stream_start_file_recording`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordingFile {
    pub uri: String,
}

/// Finished stream file recording.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioStreamFileRecordingResult {
    pub uri: String,
    pub channels: u32,
    pub duration: f64,
    pub encoding: AudioStreamEncoding,
    pub sample_rate: u32,
    pub size: u64,
}

/// Stream snapshot. `channels` and `sample_rate` are the delivered values after `stream_start`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioStreamStatus {
    pub is_streaming: bool,
    pub channels: u32,
    pub sample_rate: u32,
}

/// One captured PCM buffer. `data` is base64, interleaved, little-endian.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AudioStreamBuffer {
    pub channels: u32,
    pub data: String,
    pub sample_rate: u32,
    pub timestamp: f64,
}

#[derive(Serialize)]
struct ActiveRequest {
    active: bool,
}

#[derive(Serialize)]
struct PreloadRequest<'a> {
    source: &'a AudioSource,
    #[serde(skip_serializing_if = "Option::is_none")]
    preferred_forward_buffer_duration: Option<f64>,
}

#[derive(Serialize)]
struct SourceRequest<'a> {
    source: &'a AudioSource,
}

#[derive(Serialize)]
struct CreatePlayerRequest<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<&'a AudioSource>,
    options: &'a AudioPlayerOptions,
}

#[derive(Serialize)]
struct IdRequest<'a> {
    id: &'a str,
}

#[derive(Serialize)]
struct ReplaceRequest<'a> {
    id: &'a str,
    source: &'a AudioSource,
}

#[derive(Serialize)]
struct SeekRequest<'a> {
    id: &'a str,
    seconds: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    tolerance_millis_before: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tolerance_millis_after: Option<f64>,
}

#[derive(Serialize)]
struct RateRequest<'a> {
    id: &'a str,
    rate: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pitch_correction_quality: Option<PitchCorrectionQuality>,
}

#[derive(Serialize)]
struct LockScreenRequest<'a> {
    id: &'a str,
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    metadata: Option<&'a AudioMetadata>,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<&'a AudioLockScreenOptions>,
}

#[derive(Serialize)]
struct MetadataRequest<'a> {
    id: &'a str,
    metadata: &'a AudioMetadata,
}

#[derive(Serialize)]
struct VolumeRequest<'a> {
    id: &'a str,
    volume: f64,
}

#[derive(Serialize)]
struct MutedRequest<'a> {
    id: &'a str,
    muted: bool,
}

#[derive(Serialize)]
struct LoopRequest<'a> {
    id: &'a str,
    #[serde(rename = "loop")]
    loop_: bool,
}

#[derive(Serialize)]
struct TimeRequest<'a> {
    id: &'a str,
    seconds: f64,
}

#[derive(Serialize)]
struct PitchRequest<'a> {
    id: &'a str,
    should_correct_pitch: bool,
}

#[derive(Serialize)]
struct AddTrackRequest<'a> {
    id: &'a str,
    source: &'a AudioSource,
}

#[derive(Serialize)]
struct InsertTrackRequest<'a> {
    id: &'a str,
    source: &'a AudioSource,
    index: u32,
}

#[derive(Serialize)]
struct IndexRequest<'a> {
    id: &'a str,
    index: u32,
}

#[derive(Serialize)]
struct PlaylistLoopRequest<'a> {
    id: &'a str,
    #[serde(rename = "loop")]
    loop_mode: PlaylistLoopMode,
}

#[derive(Serialize)]
struct PrepareRequest<'a> {
    id: &'a str,
    #[serde(flatten)]
    options: &'a RecordingOptions,
}

#[derive(Serialize)]
struct RecordRequest<'a> {
    id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    at_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    for_duration: Option<f64>,
}

#[derive(Serialize)]
struct SecondsRequest<'a> {
    id: &'a str,
    seconds: f64,
}

#[derive(Serialize)]
struct InputRequest<'a> {
    id: &'a str,
    input_uid: &'a str,
}

#[derive(Serialize)]
struct StreamFileRequest<'a> {
    id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    directory: Option<RecordingDirectory>,
    #[serde(skip_serializing_if = "Option::is_none")]
    format: Option<StreamFileFormat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    uri: Option<&'a str>,
}

/// Pauses every player when `active` is false, and blocks later play calls until it is true again.
pub async fn set_is_audio_active(active: bool) -> Result<(), PluginError> {
    invoke("audio", "set_is_audio_active", &ActiveRequest { active }).await
}

/// Updates the audio session. Only fields set on `mode` change.
pub async fn set_audio_mode(mode: &AudioMode) -> Result<(), PluginError> {
    invoke("audio", "set_audio_mode", mode).await
}

/// Asks for microphone access and returns the permission.
pub async fn request_recording_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("audio", "request_recording_permissions", &serde_json::json!({})).await
}

/// Reads microphone permission without prompting.
pub async fn get_recording_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("audio", "get_recording_permissions", &serde_json::json!({})).await
}

/// Asks for notification permission. Android only. iOS and web return `unavailable`.
pub async fn request_notification_permissions() -> Result<PermissionResponse, PluginError> {
    invoke("audio", "request_notification_permissions", &serde_json::json!({})).await
}

/// Buffers `source` so a later player can start sooner.
pub async fn preload(source: &AudioSource, preferred_forward_buffer_duration: Option<f64>) -> Result<(), PluginError> {
    invoke(
        "audio",
        "preload",
        &PreloadRequest {
            source,
            preferred_forward_buffer_duration,
        },
    )
    .await
}

/// Drops one preloaded source.
pub async fn clear_preloaded_source(source: &AudioSource) -> Result<(), PluginError> {
    invoke("audio", "clear_preloaded_source", &SourceRequest { source }).await
}

/// Drops every preloaded source.
pub async fn clear_all_preloaded_sources() -> Result<(), PluginError> {
    invoke("audio", "clear_all_preloaded_sources", &serde_json::json!({})).await
}

/// URIs still in the preload cache.
pub async fn get_preloaded_sources() -> Result<Vec<String>, PluginError> {
    invoke("audio", "get_preloaded_sources", &serde_json::json!({})).await
}

/// Creates a player. `source` may be omitted. Call `player_remove` when it is no longer needed.
pub async fn create_audio_player(
    source: Option<&AudioSource>,
    options: &AudioPlayerOptions,
) -> Result<AudioHandle, PluginError> {
    invoke("audio", "create_audio_player", &CreatePlayerRequest { source, options }).await
}

/// Creates a playlist. Call `playlist_destroy` when it is no longer needed.
pub async fn create_audio_playlist(options: &AudioPlaylistOptions) -> Result<AudioHandle, PluginError> {
    invoke("audio", "create_audio_playlist", options).await
}

/// Creates a recorder. Pass `high_quality` or `low_quality` for the expo presets.
pub async fn create_audio_recorder(options: &RecordingOptions) -> Result<AudioHandle, PluginError> {
    invoke("audio", "create_audio_recorder", options).await
}

/// Creates a PCM microphone stream. Defaults are 1 channel, float32, 48000 Hz.
pub async fn create_audio_stream(options: &AudioStreamOptions) -> Result<AudioHandle, PluginError> {
    invoke("audio", "create_audio_stream", options).await
}

/// Starts playback. Fails with `not_allowed` while audio is inactive.
pub async fn player_play(id: &str) -> Result<(), PluginError> {
    invoke("audio", "player_play", &IdRequest { id }).await
}

/// Pauses the player.
pub async fn player_pause(id: &str) -> Result<(), PluginError> {
    invoke("audio", "player_pause", &IdRequest { id }).await
}

/// Loads a new source into the player.
pub async fn player_replace(id: &str, source: &AudioSource) -> Result<(), PluginError> {
    invoke("audio", "player_replace", &ReplaceRequest { id, source }).await
}

/// Seeks to `seconds`. The tolerances are iOS only.
pub async fn player_seek_to(
    id: &str,
    seconds: f64,
    tolerance_millis_before: Option<f64>,
    tolerance_millis_after: Option<f64>,
) -> Result<(), PluginError> {
    invoke(
        "audio",
        "player_seek_to",
        &SeekRequest {
            id,
            seconds,
            tolerance_millis_before,
            tolerance_millis_after,
        },
    )
    .await
}

/// Sets the playback rate. Android allows 0.1 to 2.0. iOS allows 0.0 to 2.0.
pub async fn player_set_playback_rate(
    id: &str,
    rate: f64,
    pitch_correction_quality: Option<PitchCorrectionQuality>,
) -> Result<(), PluginError> {
    invoke(
        "audio",
        "player_set_playback_rate",
        &RateRequest {
            id,
            rate,
            pitch_correction_quality,
        },
    )
    .await
}

/// Releases the player. This is expo's `remove` (the guide's `release`).
pub async fn player_remove(id: &str) -> Result<(), PluginError> {
    invoke("audio", "player_remove", &IdRequest { id }).await
}

/// Clears lock screen controls owned by this player.
pub async fn player_clear_lock_screen_controls(id: &str) -> Result<(), PluginError> {
    invoke("audio", "player_clear_lock_screen_controls", &IdRequest { id }).await
}

/// Shows or hides lock screen controls. Requires `do_not_mix` or `do_not_mix_persistent`.
pub async fn player_set_active_for_lock_screen(
    id: &str,
    active: bool,
    metadata: Option<&AudioMetadata>,
    options: Option<&AudioLockScreenOptions>,
) -> Result<(), PluginError> {
    invoke(
        "audio",
        "player_set_active_for_lock_screen",
        &LockScreenRequest {
            id,
            active,
            metadata,
            options,
        },
    )
    .await
}

/// Updates lock screen metadata for the active player.
pub async fn player_update_lock_screen_metadata(id: &str, metadata: &AudioMetadata) -> Result<(), PluginError> {
    invoke("audio", "player_update_lock_screen_metadata", &MetadataRequest { id, metadata }).await
}

/// Sets volume from 0.0 to 1.0.
pub async fn player_set_volume(id: &str, volume: f64) -> Result<(), PluginError> {
    invoke("audio", "player_set_volume", &VolumeRequest { id, volume }).await
}

/// Mutes or unmutes the player.
pub async fn player_set_muted(id: &str, muted: bool) -> Result<(), PluginError> {
    invoke("audio", "player_set_muted", &MutedRequest { id, muted }).await
}

/// Loops the current source when it reaches the end.
pub async fn player_set_loop(id: &str, loop_: bool) -> Result<(), PluginError> {
    invoke("audio", "player_set_loop", &LoopRequest { id, loop_ }).await
}

/// Seeks by assigning `currentTime`.
pub async fn player_set_current_time(id: &str, seconds: f64) -> Result<(), PluginError> {
    invoke("audio", "player_set_current_time", &TimeRequest { id, seconds }).await
}

/// Turns pitch correction on or off for rate changes.
pub async fn player_set_should_correct_pitch(id: &str, should_correct_pitch: bool) -> Result<(), PluginError> {
    invoke(
        "audio",
        "player_set_should_correct_pitch",
        &PitchRequest {
            id,
            should_correct_pitch,
        },
    )
    .await
}

/// Reads the player status. `did_just_finish` clears after this call.
pub async fn player_get_status(id: &str) -> Result<AudioStatus, PluginError> {
    invoke("audio", "player_get_status", &IdRequest { id }).await
}

/// Returns waveform samples queued since the last call and enables sampling.
pub async fn player_take_samples(id: &str) -> Result<Vec<AudioSample>, PluginError> {
    invoke("audio", "player_take_samples", &IdRequest { id }).await
}

/// Appends a track.
pub async fn playlist_add(id: &str, source: &AudioSource) -> Result<(), PluginError> {
    invoke("audio", "playlist_add", &AddTrackRequest { id, source }).await
}

/// Inserts a track at `index`.
pub async fn playlist_insert(id: &str, source: &AudioSource, index: u32) -> Result<(), PluginError> {
    invoke("audio", "playlist_insert", &InsertTrackRequest { id, source, index }).await
}

/// Removes the track at `index`.
pub async fn playlist_remove(id: &str, index: u32) -> Result<(), PluginError> {
    invoke("audio", "playlist_remove", &IndexRequest { id, index }).await
}

/// Removes every track.
pub async fn playlist_clear(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_clear", &IdRequest { id }).await
}

/// Skips to the next track. Wraps only when `loop` is `all`.
pub async fn playlist_next(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_next", &IdRequest { id }).await
}

/// Skips to the previous track. Wraps only when `loop` is `all`.
pub async fn playlist_previous(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_previous", &IdRequest { id }).await
}

/// Jumps to `index`.
pub async fn playlist_skip_to(id: &str, index: u32) -> Result<(), PluginError> {
    invoke("audio", "playlist_skip_to", &IndexRequest { id, index }).await
}

/// Plays the current track.
pub async fn playlist_play(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_play", &IdRequest { id }).await
}

/// Pauses the playlist.
pub async fn playlist_pause(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_pause", &IdRequest { id }).await
}

/// Seeks within the current track.
pub async fn playlist_seek_to(id: &str, seconds: f64) -> Result<(), PluginError> {
    invoke("audio", "playlist_seek_to", &TimeRequest { id, seconds }).await
}

/// Sets playlist volume from 0.0 to 1.0.
pub async fn playlist_set_volume(id: &str, volume: f64) -> Result<(), PluginError> {
    invoke("audio", "playlist_set_volume", &VolumeRequest { id, volume }).await
}

/// Mutes or unmutes the playlist.
pub async fn playlist_set_muted(id: &str, muted: bool) -> Result<(), PluginError> {
    invoke("audio", "playlist_set_muted", &MutedRequest { id, muted }).await
}

/// Sets playlist repeat to `none`, `single`, or `all`.
pub async fn playlist_set_loop(id: &str, loop_mode: PlaylistLoopMode) -> Result<(), PluginError> {
    invoke("audio", "playlist_set_loop", &PlaylistLoopRequest { id, loop_mode }).await
}

/// Sets the playlist playback rate. Android allows 0.1 to 2.0. iOS allows 0.0 to 2.0.
pub async fn playlist_set_playback_rate(
    id: &str,
    rate: f64,
    pitch_correction_quality: Option<PitchCorrectionQuality>,
) -> Result<(), PluginError> {
    invoke(
        "audio",
        "playlist_set_playback_rate",
        &RateRequest {
            id,
            rate,
            pitch_correction_quality,
        },
    )
    .await
}

/// Releases the playlist.
pub async fn playlist_destroy(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_destroy", &IdRequest { id }).await
}

/// Clears lock screen controls owned by this playlist.
pub async fn playlist_clear_lock_screen_controls(id: &str) -> Result<(), PluginError> {
    invoke("audio", "playlist_clear_lock_screen_controls", &IdRequest { id }).await
}

/// Shows or hides lock screen controls for this playlist.
pub async fn playlist_set_active_for_lock_screen(
    id: &str,
    active: bool,
    metadata: Option<&AudioMetadata>,
    options: Option<&AudioLockScreenOptions>,
) -> Result<(), PluginError> {
    invoke(
        "audio",
        "playlist_set_active_for_lock_screen",
        &LockScreenRequest {
            id,
            active,
            metadata,
            options,
        },
    )
    .await
}

/// Updates lock screen metadata for the active playlist.
pub async fn playlist_update_lock_screen_metadata(id: &str, metadata: &AudioMetadata) -> Result<(), PluginError> {
    invoke(
        "audio",
        "playlist_update_lock_screen_metadata",
        &MetadataRequest { id, metadata },
    )
    .await
}

/// Reads the playlist status.
pub async fn playlist_get_status(id: &str) -> Result<AudioPlaylistStatus, PluginError> {
    invoke("audio", "playlist_get_status", &IdRequest { id }).await
}

/// Returns track changes since the last call.
pub async fn playlist_take_events(id: &str) -> Result<Vec<PlaylistTrackChange>, PluginError> {
    invoke("audio", "playlist_take_events", &IdRequest { id }).await
}

/// Prepares the recorder. Omitted fields keep the options from `create_audio_recorder`.
pub async fn recorder_prepare(id: &str, options: &RecordingOptions) -> Result<(), PluginError> {
    invoke("audio", "recorder_prepare", &PrepareRequest { id, options }).await
}

/// Starts recording. `at_time` is iOS only. `for_duration` stops after that many unpaused seconds.
pub async fn recorder_record(id: &str, at_time: Option<f64>, for_duration: Option<f64>) -> Result<(), PluginError> {
    invoke(
        "audio",
        "recorder_record",
        &RecordRequest {
            id,
            at_time,
            for_duration,
        },
    )
    .await
}

/// Pauses the recording.
pub async fn recorder_pause(id: &str) -> Result<(), PluginError> {
    invoke("audio", "recorder_pause", &IdRequest { id }).await
}

/// Stops the recording. The file URI is `url` on the recorder status.
pub async fn recorder_stop(id: &str) -> Result<(), PluginError> {
    invoke("audio", "recorder_stop", &IdRequest { id }).await
}

/// Reads the recorder status.
pub async fn recorder_get_status(id: &str) -> Result<RecorderState, PluginError> {
    invoke("audio", "recorder_get_status", &IdRequest { id }).await
}

/// Lists recording inputs. The recorder must be prepared.
pub async fn recorder_get_available_inputs(id: &str) -> Result<Vec<RecordingInput>, PluginError> {
    invoke("audio", "recorder_get_available_inputs", &IdRequest { id }).await
}

/// Reads the selected recording input. The recorder must be prepared.
pub async fn recorder_get_current_input(id: &str) -> Result<RecordingInput, PluginError> {
    invoke("audio", "recorder_get_current_input", &IdRequest { id }).await
}

/// Selects a recording input by `uid`.
pub async fn recorder_set_input(id: &str, input_uid: &str) -> Result<(), PluginError> {
    invoke("audio", "recorder_set_input", &InputRequest { id, input_uid }).await
}

/// Stops after `seconds`. Deprecated: use `recorder_record` with `for_duration`.
pub async fn recorder_record_for_duration(id: &str, seconds: f64) -> Result<(), PluginError> {
    invoke("audio", "recorder_record_for_duration", &SecondsRequest { id, seconds }).await
}

/// Starts after `seconds` on iOS. Deprecated: use `recorder_record` with `at_time`.
pub async fn recorder_start_recording_at_time(id: &str, seconds: f64) -> Result<(), PluginError> {
    invoke("audio", "recorder_start_recording_at_time", &SecondsRequest { id, seconds }).await
}

/// Starts microphone capture. Requires recording permission.
pub async fn stream_start(id: &str) -> Result<(), PluginError> {
    invoke("audio", "stream_start", &IdRequest { id }).await
}

/// Stops capture and finalizes an open file recording.
pub async fn stream_stop(id: &str) -> Result<(), PluginError> {
    invoke("audio", "stream_stop", &IdRequest { id }).await
}

/// Writes captured PCM to a file. The stream must already be started. Format defaults to wav.
pub async fn stream_start_file_recording(
    id: &str,
    options: &AudioStreamFileRecordingOptions,
) -> Result<RecordingFile, PluginError> {
    invoke(
        "audio",
        "stream_start_file_recording",
        &StreamFileRequest {
            id,
            directory: options.directory,
            format: options.format,
            uri: options.uri.as_deref(),
        },
    )
    .await
}

/// Closes the stream file recording and returns its metadata.
pub async fn stream_stop_file_recording(id: &str) -> Result<AudioStreamFileRecordingResult, PluginError> {
    invoke("audio", "stream_stop_file_recording", &IdRequest { id }).await
}

/// Reads whether the stream is capturing, and the delivered channel count and sample rate.
pub async fn stream_get_status(id: &str) -> Result<AudioStreamStatus, PluginError> {
    invoke("audio", "stream_get_status", &IdRequest { id }).await
}

/// Returns PCM buffers queued since the last call. `data` is base64.
pub async fn stream_take_buffers(id: &str) -> Result<Vec<AudioStreamBuffer>, PluginError> {
    invoke("audio", "stream_take_buffers", &IdRequest { id }).await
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
    async fn set_audio_mode_sends_only_the_fields_that_were_set() {
        let _guard = MockGuard::install();
        install_mock_plugin("audio", |method, payload| {
            assert_eq!(method, "set_audio_mode");
            assert_eq!(
                payload,
                r#"{"interruption_mode":"mix_with_others","plays_in_silent_mode":true,"should_play_in_background":true}"#
            );
            Ok(json!(null))
        });
        set_audio_mode(&AudioMode {
            interruption_mode: Some(InterruptionMode::MixWithOthers),
            plays_in_silent_mode: Some(true),
            should_play_in_background: Some(true),
            ..AudioMode::default()
        })
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn create_audio_player_sends_the_source_and_options() {
        let _guard = MockGuard::install();
        install_mock_plugin("audio", |method, payload| {
            assert_eq!(method, "create_audio_player");
            assert_eq!(
                payload,
                r#"{"source":"https://example.com/a.mp3","options":{"download_first":true,"update_interval":500}}"#
            );
            Ok(json!({ "id": "player-1" }))
        });
        let handle = create_audio_player(
            Some(&AudioSource::Uri("https://example.com/a.mp3".to_string())),
            &AudioPlayerOptions {
                download_first: Some(true),
                update_interval: Some(500),
                ..AudioPlayerOptions::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(handle.id, "player-1");
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("audio", |_method, _payload| {
            Err(("permission_denied".into(), "Microphone permission was denied".into()))
        });
        let error = request_recording_permissions().await.unwrap_err();
        assert_eq!(error.sdk, "audio");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "Microphone permission was denied");
    }

    #[tokio::test]
    async fn a_missing_host_is_not_installed() {
        let _guard = MockGuard::install();
        let error = get_recording_permissions().await.unwrap_err();
        assert_eq!(error.sdk, "audio");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_an_invalid_response() {
        let _guard = MockGuard::install();
        install_mock_plugin("audio", |_method, _payload| Ok(json!("yes")));
        let error = set_is_audio_active(true).await.unwrap_err();
        assert_eq!(error.sdk, "audio");
        assert_eq!(error.code, "invalid_response");
    }
}
