# geeknative-audio

Plays and records audio for a geeknative app. App Rust calls `geeknative_audio::create_audio_player`, `geeknative_audio::player_play`, `geeknative_audio::create_audio_recorder`, and the other audio functions. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors `expo-audio`. Background playback on iOS needs `UIBackgroundModes` `audio` in the app Info.plist. `set_audio_mode` still applies the audio session.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-audio
```


| Function | What it does |
|---|---|
| `high_quality() -> RecordingOptions` | `HIGH_QUALITY`, matching `RecordingPresets.HIGH_QUALITY`. |
| `low_quality() -> RecordingOptions` | `LOW_QUALITY`, matching `RecordingPresets.LOW_QUALITY`. |
| `set_is_audio_active(active) -> Result<(), PluginError>` | Pauses every player when `active` is false, and blocks later play calls until it is true again. |
| `set_audio_mode(mode) -> Result<(), PluginError>` | Updates the audio session. Only fields set on `mode` change. |
| `request_recording_permissions() -> Result<PermissionResponse, PluginError>` | Asks for microphone access and returns the permission. |
| `get_recording_permissions() -> Result<PermissionResponse, PluginError>` | Reads microphone permission without prompting. |
| `request_notification_permissions() -> Result<PermissionResponse, PluginError>` | Asks for notification permission. Android only. iOS and web return `unavailable`. |
| `preload(source, preferred_forward_buffer_duration) -> Result<(), PluginError>` | Buffers `source` so a later player can start sooner. |
| `clear_preloaded_source(source) -> Result<(), PluginError>` | Drops one preloaded source. |
| `clear_all_preloaded_sources() -> Result<(), PluginError>` | Drops every preloaded source. |
| `get_preloaded_sources() -> Result<Vec<String>, PluginError>` | URIs still in the preload cache. |
| `create_audio_player(source, options) -> Result<AudioHandle, PluginError>` | Creates a player. `source` may be omitted. Call `player_remove` when it is no longer needed. |
| `create_audio_playlist(options) -> Result<AudioHandle, PluginError>` | Creates a playlist. Call `playlist_destroy` when it is no longer needed. |
| `create_audio_recorder(options) -> Result<AudioHandle, PluginError>` | Creates a recorder. Pass `high_quality` or `low_quality` for the expo presets. |
| `create_audio_stream(options) -> Result<AudioHandle, PluginError>` | Creates a PCM microphone stream. Defaults are 1 channel, float32, 48000 Hz. |
| `player_play(id) -> Result<(), PluginError>` | Starts playback. Fails with `not_allowed` while audio is inactive. |
| `player_pause(id) -> Result<(), PluginError>` | Pauses the player. |
| `player_replace(id, source) -> Result<(), PluginError>` | Loads a new source into the player. |
| `player_seek_to(id, seconds, tolerance_millis_before, tolerance_millis_after) -> Result<(), PluginError>` | Seeks to `seconds`. The tolerances are iOS only. |
| `player_set_playback_rate(id, rate, pitch_correction_quality) -> Result<(), PluginError>` | Sets the playback rate. Android allows 0.1 to 2.0. iOS allows 0.0 to 2.0. |
| `player_remove(id) -> Result<(), PluginError>` | Releases the player. This is expo's `remove` (the guide's `release`). |
| `player_clear_lock_screen_controls(id) -> Result<(), PluginError>` | Clears lock screen controls owned by this player. |
| `player_set_active_for_lock_screen(id, active, metadata, options) -> Result<(), PluginError>` | Shows or hides lock screen controls. Requires `do_not_mix` or `do_not_mix_persistent`. |
| `player_update_lock_screen_metadata(id, metadata) -> Result<(), PluginError>` | Updates lock screen metadata for the active player. |
| `player_set_volume(id, volume) -> Result<(), PluginError>` | Sets volume from 0.0 to 1.0. |
| `player_set_muted(id, muted) -> Result<(), PluginError>` | Mutes or unmutes the player. |
| `player_set_loop(id, loop_) -> Result<(), PluginError>` | Loops the current source when it reaches the end. |
| `player_set_current_time(id, seconds) -> Result<(), PluginError>` | Seeks by assigning `currentTime`. |
| `player_set_should_correct_pitch(id, should_correct_pitch) -> Result<(), PluginError>` | Turns pitch correction on or off for rate changes. |
| `player_get_status(id) -> Result<AudioStatus, PluginError>` | Reads the player status. `did_just_finish` clears after this call. |
| `player_take_samples(id) -> Result<Vec<AudioSample>, PluginError>` | Returns waveform samples queued since the last call and enables sampling. |
| `playlist_add(id, source) -> Result<(), PluginError>` | Appends a track. |
| `playlist_insert(id, source, index) -> Result<(), PluginError>` | Inserts a track at `index`. |
| `playlist_remove(id, index) -> Result<(), PluginError>` | Removes the track at `index`. |
| `playlist_clear(id) -> Result<(), PluginError>` | Removes every track. |
| `playlist_next(id) -> Result<(), PluginError>` | Skips to the next track. Wraps only when `loop` is `all`. |
| `playlist_previous(id) -> Result<(), PluginError>` | Skips to the previous track. Wraps only when `loop` is `all`. |
| `playlist_skip_to(id, index) -> Result<(), PluginError>` | Jumps to `index`. |
| `playlist_play(id) -> Result<(), PluginError>` | Plays the current track. |
| `playlist_pause(id) -> Result<(), PluginError>` | Pauses the playlist. |
| `playlist_seek_to(id, seconds) -> Result<(), PluginError>` | Seeks within the current track. |
| `playlist_set_volume(id, volume) -> Result<(), PluginError>` | Sets playlist volume from 0.0 to 1.0. |
| `playlist_set_muted(id, muted) -> Result<(), PluginError>` | Mutes or unmutes the playlist. |
| `playlist_set_loop(id, loop_mode) -> Result<(), PluginError>` | Sets playlist repeat to `none`, `single`, or `all`. |
| `playlist_set_playback_rate(id, rate, pitch_correction_quality) -> Result<(), PluginError>` | Sets the playlist playback rate. Android allows 0.1 to 2.0. iOS allows 0.0 to 2.0. |
| `playlist_destroy(id) -> Result<(), PluginError>` | Releases the playlist. |
| `playlist_clear_lock_screen_controls(id) -> Result<(), PluginError>` | Clears lock screen controls owned by this playlist. |
| `playlist_set_active_for_lock_screen(id, active, metadata, options) -> Result<(), PluginError>` | Shows or hides lock screen controls for this playlist. |
| `playlist_update_lock_screen_metadata(id, metadata) -> Result<(), PluginError>` | Updates lock screen metadata for the active playlist. |
| `playlist_get_status(id) -> Result<AudioPlaylistStatus, PluginError>` | Reads the playlist status. |
| `playlist_take_events(id) -> Result<Vec<PlaylistTrackChange>, PluginError>` | Returns track changes since the last call. |
| `recorder_prepare(id, options) -> Result<(), PluginError>` | Prepares the recorder. Omitted fields keep the options from `create_audio_recorder`. |
| `recorder_record(id, at_time, for_duration) -> Result<(), PluginError>` | Starts recording. `at_time` is iOS only. `for_duration` stops after that many unpaused seconds. |
| `recorder_pause(id) -> Result<(), PluginError>` | Pauses the recording. |
| `recorder_stop(id) -> Result<(), PluginError>` | Stops the recording. The file URI is `url` on the recorder status. |
| `recorder_get_status(id) -> Result<RecorderState, PluginError>` | Reads the recorder status. |
| `recorder_get_available_inputs(id) -> Result<Vec<RecordingInput>, PluginError>` | Lists recording inputs. The recorder must be prepared. |
| `recorder_get_current_input(id) -> Result<RecordingInput, PluginError>` | Reads the selected recording input. The recorder must be prepared. |
| `recorder_set_input(id, input_uid) -> Result<(), PluginError>` | Selects a recording input by `uid`. |
| `recorder_record_for_duration(id, seconds) -> Result<(), PluginError>` | Stops after `seconds`. Deprecated: use `recorder_record` with `for_duration`. |
| `recorder_start_recording_at_time(id, seconds) -> Result<(), PluginError>` | Starts after `seconds` on iOS. Deprecated: use `recorder_record` with `at_time`. |
| `stream_start(id) -> Result<(), PluginError>` | Starts microphone capture. Requires recording permission. |
| `stream_stop(id) -> Result<(), PluginError>` | Stops capture and finalizes an open file recording. |
| `stream_start_file_recording(id, options) -> Result<RecordingFile, PluginError>` | Writes captured PCM to a file. The stream must already be started. Format defaults to wav. |
| `stream_stop_file_recording(id) -> Result<AudioStreamFileRecordingResult, PluginError>` | Closes the stream file recording and returns its metadata. |
| `stream_get_status(id) -> Result<AudioStreamStatus, PluginError>` | Reads whether the stream is capturing, and the delivered channel count and sample rate. |
| `stream_take_buffers(id) -> Result<Vec<AudioStreamBuffer>, PluginError>` | Returns PCM buffers queued since the last call. `data` is base64. |

`RecordingOptions::high_quality()` and `RecordingOptions::low_quality()` are the same presets as `high_quality()` and `low_quality()`.
