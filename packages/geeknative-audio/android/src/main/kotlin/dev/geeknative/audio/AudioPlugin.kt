package dev.geeknative.audio

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.math.max

/**
 * Host plugin for `geeknative_audio`. One `invoke` entry, same JSON envelope as a native module.
 */
@UnstableApi
object AudioPlugin {
    private var active = true
    private val mode = Mode()
    private val preloaded = linkedMapOf<String, Double>()
    private val players = linkedMapOf<String, PlayerBox>()
    private val playlists = linkedMapOf<String, PlaylistBox>()
    private val recorders = linkedMapOf<String, RecorderBox>()
    private val streams = linkedMapOf<String, StreamBox>()
    private var lockKind: String? = null
    private var lockId: String? = null
    private var seq = 0

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            when (method) {
                "set_is_audio_active" -> setActive(payloadJson)
                "set_audio_mode" -> setMode(context, payloadJson)
                "request_recording_permissions" -> recordingPermission(context, true)
                "get_recording_permissions" -> recordingPermission(context, false)
                "request_notification_permissions" -> notificationPermission(context)
                "preload" -> preload(payloadJson)
                "clear_preloaded_source" -> clearPreloaded(payloadJson)
                "clear_all_preloaded_sources" -> {
                    preloaded.clear()
                    ok(null)
                }
                "get_preloaded_sources" -> ok(JSONArray(preloaded.keys.toList()))
                "create_audio_player" -> createPlayer(payloadJson)
                "create_audio_playlist" -> createPlaylist(payloadJson)
                "create_audio_recorder" -> createRecorder(payloadJson)
                "create_audio_stream" -> createStream(payloadJson)
                "player_play" -> playerPlay(context, payloadJson)
                "player_pause" -> playerPause(payloadJson)
                "player_replace" -> playerReplace(context, payloadJson)
                "player_seek_to", "player_set_current_time" -> playerSeek(payloadJson)
                "player_set_playback_rate" -> playerRate(payloadJson)
                "player_remove" -> playerRemove(context, payloadJson)
                "player_clear_lock_screen_controls" -> clearLock(payloadJson, "player")
                "player_set_active_for_lock_screen" -> setLock(context, payloadJson, "player")
                "player_update_lock_screen_metadata" -> updateLock(payloadJson, "player")
                "player_set_volume" -> playerVolume(payloadJson)
                "player_set_muted" -> playerMuted(payloadJson)
                "player_set_loop" -> playerLoop(payloadJson)
                "player_set_should_correct_pitch" -> playerPitch(payloadJson)
                "player_get_status" -> playerStatus(payloadJson)
                "player_take_samples" -> playerSamples(context, payloadJson)
                "playlist_add" -> playlistAdd(payloadJson)
                "playlist_insert" -> playlistInsert(payloadJson)
                "playlist_remove" -> playlistRemove(payloadJson)
                "playlist_clear" -> playlistClear(payloadJson)
                "playlist_next" -> playlistMove(1, payloadJson)
                "playlist_previous" -> playlistMove(-1, payloadJson)
                "playlist_skip_to" -> playlistSkip(payloadJson)
                "playlist_play" -> playlistPlay(context, payloadJson)
                "playlist_pause" -> playlistPause(payloadJson)
                "playlist_seek_to" -> playlistSeek(payloadJson)
                "playlist_set_volume" -> playlistVolume(payloadJson)
                "playlist_set_muted" -> playlistMuted(payloadJson)
                "playlist_set_loop" -> playlistLoop(payloadJson)
                "playlist_set_playback_rate" -> playlistRate(payloadJson)
                "playlist_destroy" -> playlistDestroy(context, payloadJson)
                "playlist_clear_lock_screen_controls" -> clearLock(payloadJson, "playlist")
                "playlist_set_active_for_lock_screen" -> setLock(context, payloadJson, "playlist")
                "playlist_update_lock_screen_metadata" -> updateLock(payloadJson, "playlist")
                "playlist_get_status" -> playlistStatus(payloadJson)
                "playlist_take_events" -> playlistEvents(payloadJson)
                "recorder_prepare" -> recorderPrepare(context, payloadJson)
                "recorder_record" -> recorderRecord(context, payloadJson, "at_time", "for_duration")
                "recorder_pause" -> recorderPause(payloadJson)
                "recorder_stop" -> recorderStop(context, payloadJson)
                "recorder_get_status" -> recorderStatus(payloadJson)
                "recorder_get_available_inputs" -> recorderInputs(context, payloadJson)
                "recorder_get_current_input" -> recorderCurrentInput(context, payloadJson)
                "recorder_set_input" -> recorderSetInput(context, payloadJson)
                "recorder_record_for_duration" -> recorderRecord(context, payloadJson, null, "seconds")
                "recorder_start_recording_at_time" -> recorderRecord(context, payloadJson, "seconds", null)
                "stream_start" -> streamStart(context, payloadJson)
                "stream_stop" -> streamStop(context, payloadJson)
                "stream_start_file_recording" -> streamStartFile(context, payloadJson)
                "stream_stop_file_recording" -> streamStopFile(payloadJson)
                "stream_get_status" -> streamStatus(payloadJson)
                "stream_take_buffers" -> streamBuffers(payloadJson)
                else -> err("method_not_found", "Unknown audio method '$method'")
            }
        }
    }

    private fun nextId(prefix: String): String {
        seq += 1
        return "$prefix$seq"
    }

    private fun setActive(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        if (!payload.has("active") || payload.get("active") !is Boolean) {
            return err("invalid_argument", "active must be a boolean")
        }
        active = payload.getBoolean("active")
        if (!active) {
            players.values.forEach { pausePlayer(it) }
            playlists.values.forEach { pausePlaylist(it) }
        }
        return ok(null)
    }

    private fun setMode(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val modes = setOf("mix_with_others", "do_not_mix", "do_not_mix_persistent", "duck_others")
        if (payload.has("interruption_mode") && payload.optString("interruption_mode") !in modes) {
            return err("invalid_argument", "interruption_mode is not a known mode")
        }
        if (payload.has("interruption_mode_android") && payload.optString("interruption_mode_android") !in modes) {
            return err("invalid_argument", "interruption_mode_android is not a known mode")
        }
        for (key in listOf("allows_background_recording", "allows_recording", "plays_in_silent_mode", "should_play_in_background", "should_route_through_earpiece")) {
            if (payload.has(key) && !payload.isNull(key) && payload.get(key) !is Boolean) {
                return err("invalid_argument", "$key must be a boolean")
            }
        }
        if (payload.has("interruption_mode")) mode.interruption = payload.getString("interruption_mode")
        else if (payload.has("interruption_mode_android")) mode.interruption = payload.getString("interruption_mode_android")
        if (payload.has("allows_background_recording")) mode.allowsBackgroundRecording = payload.getBoolean("allows_background_recording")
        if (payload.has("allows_recording")) mode.allowsRecording = payload.getBoolean("allows_recording")
        if (payload.has("plays_in_silent_mode")) mode.playsInSilentMode = payload.getBoolean("plays_in_silent_mode")
        if (payload.has("should_play_in_background")) mode.shouldPlayInBackground = payload.getBoolean("should_play_in_background")
        if (payload.has("should_route_through_earpiece")) mode.earpiece = payload.getBoolean("should_route_through_earpiece")
        applyFocus(context)
        applyRoute(context)
        return ok(null)
    }

    private fun recordingPermission(context: Context, request: Boolean): String {
        val granted = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (granted) return permission("granted", true)
        return permission(if (request) "denied" else "undetermined", true)
    }

    private fun notificationPermission(context: Context): String {
        if (Build.VERSION.SDK_INT < 33) return permission("granted", true)
        val granted = context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return if (granted) permission("granted", true) else permission("denied", true)
    }

    private fun preload(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val source = readSource(payload.opt("source")) ?: return err("invalid_argument", "audio source needs a uri")
        if (payload.has("preferred_forward_buffer_duration") && !payload.isNull("preferred_forward_buffer_duration")) {
            val duration = payload.optDouble("preferred_forward_buffer_duration")
            if (!duration.isFinite() || duration < 0) {
                return err("invalid_argument", "preferred_forward_buffer_duration must be a non-negative number")
            }
            preloaded[source.uri] = duration
        } else {
            preloaded[source.uri] = 10.0
        }
        return ok(null)
    }

    private fun clearPreloaded(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val source = readSource(payload.opt("source")) ?: return err("invalid_argument", "audio source needs a uri")
        preloaded.remove(source.uri)
        return ok(null)
    }

    private fun createPlayer(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val raw = if (payload.has("source")) payload.opt("source") else null
        val source = if (raw == null || raw == JSONObject.NULL) null else readSource(raw) ?: return err("invalid_argument", "audio source needs a uri")
        val options = payload.optJSONObject("options")
        val origin = options?.optString("cross_origin", "")
        if (!origin.isNullOrEmpty() && origin != "anonymous" && origin != "use_credentials") {
            return err("invalid_argument", "cross_origin must be anonymous or use_credentials")
        }
        val id = nextId("player")
        val box = PlayerBox(id)
        box.source = source
        box.downloadFirst = options?.optBoolean("download_first") == true
        players[id] = box
        return ok(JSONObject().put("id", id))
    }

    private fun createPlaylist(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val options = payload.optJSONObject("options") ?: payload
        val sources = mutableListOf<Source>()
        if (options.has("sources")) {
            val list = options.optJSONArray("sources") ?: return err("invalid_argument", "sources must be a list")
            for (index in 0 until list.length()) {
                sources += readSource(list.opt(index)) ?: return err("invalid_argument", "audio source needs a uri")
            }
        }
        val loop = if (options.has("loop")) options.optString("loop") else "none"
        if (loop !in setOf("none", "single", "all")) return err("invalid_argument", "loop must be none, single, or all")
        val id = nextId("playlist")
        val box = PlaylistBox(id)
        box.sources = sources
        box.loop = loop
        playlists[id] = box
        return ok(JSONObject().put("id", id))
    }

    private fun createRecorder(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val name = payload.optString("file_name", "")
        if (badFileName(name)) return err("invalid_argument", "file_name cannot contain a path")
        val id = nextId("recorder")
        recorders[id] = RecorderBox(id, JSONObject(payload.toString()))
        return ok(JSONObject().put("id", id))
    }

    private fun createStream(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val channels = if (payload.has("channels")) payload.optInt("channels") else 1
        val sampleRate = if (payload.has("sample_rate")) payload.optInt("sample_rate") else 48000
        val encoding = if (payload.has("encoding")) payload.optString("encoding") else "float32"
        if (channels != 1 && channels != 2) return err("invalid_argument", "channels must be 1 or 2")
        if (sampleRate <= 0) return err("invalid_argument", "sample_rate must be a positive number")
        if (encoding != "float32" && encoding != "int16") return err("invalid_argument", "encoding must be float32 or int16")
        val id = nextId("stream")
        streams[id] = StreamBox(id, channels, sampleRate, encoding)
        return ok(JSONObject().put("id", id))
    }

    private fun playerPlay(context: Context, payloadJson: String): String {
        val box = player(payloadJson) ?: return playerMissing(payloadJson)
        if (!active) return err("not_allowed", "Audio is inactive")
        if (silentBlocks(context)) return err("not_allowed", "Playback is suppressed while the ringer is silent")
        val player = ensurePlayer(context, box) ?: return err("unavailable", "Audio playback is not available")
        loadPlayerItem(context, box, player)
        player.play()
        box.playing = true
        box.didJustFinish = false
        startPlaybackService(context)
        return ok(null)
    }

    private fun playerPause(payloadJson: String): String {
        val box = player(payloadJson) ?: return playerMissing(payloadJson)
        pausePlayer(box)
        return ok(null)
    }

    private fun playerReplace(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        val source = readSource(payload.opt("source")) ?: return err("invalid_argument", "audio source needs a uri")
        box.source = source
        box.loaded = false
        box.error = null
        box.didJustFinish = false
        box.player?.let { loadPlayerItem(context, box, it) }
        return ok(null)
    }

    private fun playerSeek(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        val seconds = payload.optDouble("seconds", Double.NaN)
        if (!seconds.isFinite() || seconds < 0) return err("invalid_argument", "seconds must be a non-negative number")
        box.positionMs = (seconds * 1000).toLong()
        box.player?.seekTo(box.positionMs)
        box.didJustFinish = false
        return ok(null)
    }

    private fun playerRate(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        val rate = payload.optDouble("rate", Double.NaN)
        if (!rate.isFinite() || rate < 0.1 || rate > 2.0) return err("invalid_argument", "rate must be from 0.1 to 2.0")
        val quality = payload.optString("pitch_correction_quality", "")
        if (quality.isNotEmpty() && quality !in setOf("low", "medium", "high")) {
            return err("invalid_argument", "pitch_correction_quality must be low, medium, or high")
        }
        box.rate = rate.toFloat()
        box.player?.setPlaybackSpeed(box.rate)
        return ok(null)
    }

    private fun playerRemove(context: Context, payloadJson: String): String {
        val box = player(payloadJson) ?: return playerMissing(payloadJson)
        pausePlayer(box)
        box.player?.release()
        if (lockKind == "player" && lockId == box.id) clearLockOwner(context)
        players.remove(box.id)
        return ok(null)
    }

    private fun playerVolume(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        val volume = payload.optDouble("volume", Double.NaN)
        if (!volume.isFinite() || volume < 0 || volume > 1) return err("invalid_argument", "volume must be from 0.0 to 1.0")
        box.volume = volume.toFloat()
        box.player?.volume = box.volume
        return ok(null)
    }

    private fun playerMuted(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        if (!payload.has("muted") || payload.get("muted") !is Boolean) return err("invalid_argument", "muted must be a boolean")
        box.muted = payload.getBoolean("muted")
        box.player?.volume = if (box.muted) 0f else box.volume
        return ok(null)
    }

    private fun playerLoop(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        if (!payload.has("loop") || payload.get("loop") !is Boolean) return err("invalid_argument", "loop must be a boolean")
        box.loop = payload.getBoolean("loop")
        box.player?.repeatMode = if (box.loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        return ok(null)
    }

    private fun playerPitch(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = players[payload.optString("id")] ?: return missing(payload.opt("id"), "player")
        if (!payload.has("should_correct_pitch") || payload.get("should_correct_pitch") !is Boolean) {
            return err("invalid_argument", "should_correct_pitch must be a boolean")
        }
        box.shouldCorrectPitch = payload.getBoolean("should_correct_pitch")
        return ok(null)
    }

    private fun playerStatus(payloadJson: String): String {
        val box = player(payloadJson) ?: return playerMissing(payloadJson)
        val player = box.player
        val position = player?.currentPosition ?: box.positionMs
        val duration = player?.duration?.takeIf { it > 0 } ?: 0L
        val finished = box.didJustFinish
        box.didJustFinish = false
        val playing = player?.isPlaying == true || (box.playing && player == null)
        if (player != null) box.playing = player.isPlaying
        val waiting = player?.playbackState == Player.STATE_BUFFERING
        return ok(JSONObject()
            .put("id", box.id)
            .put("current_time", position / 1000.0)
            .put("duration", duration / 1000.0)
            .put("playing", playing)
            .put("loop", box.loop)
            .put("mute", box.muted)
            .put("playback_rate", box.rate)
            .put("should_correct_pitch", box.shouldCorrectPitch)
            .put("is_loaded", player == null || player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING)
            .put("is_buffering", waiting)
            .put("is_live", player?.isCurrentMediaItemLive == true)
            .put("current_offset_from_live", JSONObject.NULL)
            .put("did_just_finish", finished)
            .put("error", box.error ?: JSONObject.NULL)
            .put("playback_state", if (box.error != null) "error" else if (playing) "playing" else "ready")
            .put("time_control_status", if (playing) "playing" else if (waiting) "waiting" else "paused")
            .put("reason_for_waiting_to_play", if (waiting) "buffering" else "")
            .put("media_services_did_reset", false))
    }

    private fun playerSamples(context: Context, payloadJson: String): String {
        val box = player(payloadJson) ?: return playerMissing(payloadJson)
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            return err("permission_denied", "Microphone permission was denied")
        }
        box.sampling = true
        return ok(JSONArray())
    }

    private fun playlistAdd(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val source = readSource(payload.opt("source")) ?: return err("invalid_argument", "audio source needs a uri")
        box.sources.add(source)
        return ok(null)
    }

    private fun playlistInsert(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val source = readSource(payload.opt("source")) ?: return err("invalid_argument", "audio source needs a uri")
        val index = payload.optInt("index", -1)
        if (!payload.has("index") || index < 0 || index > box.sources.size) return err("invalid_argument", "index is outside the playlist")
        box.sources.add(index, source)
        return ok(null)
    }

    private fun playlistRemove(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val index = payload.optInt("index", -1)
        if (!payload.has("index") || index < 0 || index >= box.sources.size) return err("invalid_argument", "index is outside the playlist")
        box.sources.removeAt(index)
        if (box.index >= box.sources.size) box.index = max(0, box.sources.size - 1)
        return ok(null)
    }

    private fun playlistClear(payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        box.sources.clear()
        box.index = 0
        pausePlaylist(box)
        return ok(null)
    }

    private fun playlistMove(direction: Int, payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        if (box.sources.isEmpty()) return ok(null)
        val previous = box.index
        var next = box.index + direction
        if (next < 0 || next >= box.sources.size) {
            if (box.loop != "all") return ok(null)
            next = if (next < 0) box.sources.size - 1 else 0
        }
        if (next == previous) return ok(null)
        box.index = next
        box.events.put(JSONObject().put("current_index", next).put("previous_index", previous))
        box.didJustFinish = false
        box.player?.let { loadPlaylistItem(it, box) }
        if (box.playing) box.player?.play()
        return ok(null)
    }

    private fun playlistSkip(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val index = payload.optInt("index", -1)
        if (!payload.has("index") || index < 0 || index >= box.sources.size) return err("invalid_argument", "index is outside the playlist")
        val previous = box.index
        box.index = index
        if (previous != index) box.events.put(JSONObject().put("current_index", index).put("previous_index", previous))
        box.player?.let { loadPlaylistItem(it, box) }
        if (box.playing) box.player?.play()
        return ok(null)
    }

    private fun playlistPlay(context: Context, payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        if (!active) return err("not_allowed", "Audio is inactive")
        if (box.sources.isEmpty()) return err("unavailable", "The playlist has no tracks")
        if (silentBlocks(context)) return err("not_allowed", "Playback is suppressed while the ringer is silent")
        val player = ensurePlaylist(context, box) ?: return err("unavailable", "Audio playback is not available")
        loadPlaylistItem(player, box)
        player.play()
        box.playing = true
        box.didJustFinish = false
        startPlaybackService(context)
        return ok(null)
    }

    private fun playlistPause(payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        pausePlaylist(box)
        return ok(null)
    }

    private fun playlistSeek(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val seconds = payload.optDouble("seconds", Double.NaN)
        if (!seconds.isFinite() || seconds < 0) return err("invalid_argument", "seconds must be a non-negative number")
        box.player?.seekTo((seconds * 1000).toLong())
        return ok(null)
    }

    private fun playlistVolume(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val volume = payload.optDouble("volume", Double.NaN)
        if (!volume.isFinite() || volume < 0 || volume > 1) return err("invalid_argument", "volume must be from 0.0 to 1.0")
        box.volume = volume.toFloat()
        box.player?.volume = box.volume
        return ok(null)
    }

    private fun playlistMuted(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        if (!payload.has("muted") || payload.get("muted") !is Boolean) return err("invalid_argument", "muted must be a boolean")
        box.muted = payload.getBoolean("muted")
        box.player?.volume = if (box.muted) 0f else box.volume
        return ok(null)
    }

    private fun playlistLoop(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val loop = payload.optString("loop")
        if (loop !in setOf("none", "single", "all")) return err("invalid_argument", "loop must be none, single, or all")
        box.loop = loop
        return ok(null)
    }

    private fun playlistRate(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = playlists[payload.optString("id")] ?: return missing(payload.opt("id"), "playlist")
        val rate = payload.optDouble("rate", Double.NaN)
        if (!rate.isFinite() || rate < 0.1 || rate > 2.0) return err("invalid_argument", "rate must be from 0.1 to 2.0")
        box.rate = rate.toFloat()
        box.player?.setPlaybackSpeed(box.rate)
        return ok(null)
    }

    private fun playlistDestroy(context: Context, payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        pausePlaylist(box)
        box.player?.release()
        if (lockKind == "playlist" && lockId == box.id) clearLockOwner(context)
        playlists.remove(box.id)
        return ok(null)
    }

    private fun playlistStatus(payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        val finished = box.didJustFinish
        box.didJustFinish = false
        val player = box.player
        val playing = player?.isPlaying == true || (box.playing && player == null && box.sources.isNotEmpty())
        if (player != null) box.playing = player.isPlaying
        val duration = player?.duration?.takeIf { it > 0 } ?: 0L
        return ok(JSONObject()
            .put("id", box.id)
            .put("current_index", if (box.sources.isEmpty()) 0 else box.index)
            .put("current_time", (player?.currentPosition ?: 0L) / 1000.0)
            .put("duration", duration / 1000.0)
            .put("playing", playing)
            .put("loop", box.loop)
            .put("muted", box.muted)
            .put("playback_rate", box.rate)
            .put("volume", box.volume)
            .put("is_loaded", box.sources.isEmpty() || player?.playbackState == Player.STATE_READY)
            .put("is_buffering", player?.playbackState == Player.STATE_BUFFERING)
            .put("did_just_finish", finished)
            .put("track_count", box.sources.size))
    }

    private fun playlistEvents(payloadJson: String): String {
        val box = playlist(payloadJson) ?: return playlistMissing(payloadJson)
        val events = box.events
        box.events = JSONArray()
        return ok(events)
    }

    private fun recorderPrepare(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = recorders[payload.optString("id")] ?: return missing(payload.opt("id"), "recorder")
        val merged = JSONObject(box.options.toString())
        val keys = payload.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            if (key != "id") merged.put(key, payload.get(key))
        }
        val name = merged.optString("file_name", "")
        if (badFileName(name)) return err("invalid_argument", "file_name cannot contain a path")
        val directory = if (merged.has("directory")) merged.optString("directory") else "cache"
        if (directory != "cache" && directory != "document") return err("invalid_argument", "directory must be cache or document")
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            return err("permission_denied", "Microphone permission was denied")
        }
        val ext = merged.optString("extension", merged.optJSONObject("android")?.optString("extension") ?: ".m4a")
        val file = recordingFile(context, if (name.isEmpty()) null else name, ext, directory) ?: return err("unavailable", "The recording file could not be created")
        val recorder = try {
            buildRecorder(context, merged, file)
        } catch (_: Throwable) {
            return err("unavailable", "The recorder could not be prepared")
        }
        box.options = merged
        box.recorder = recorder
        box.file = file
        box.prepared = true
        box.recording = false
        return ok(null)
    }

    private fun recorderRecord(context: Context, payloadJson: String, atKey: String?, durationKey: String?): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = recorders[payload.optString("id")] ?: return missing(payload.opt("id"), "recorder")
        val recorder = box.recorder
        if (!box.prepared || recorder == null) return err("not_prepared", "The recorder has not been prepared")
        if (box.recording) return err("already_recording", "The recorder is already recording")
        if (atKey != null && payload.has(atKey) && !payload.isNull(atKey)) {
            val at = payload.optDouble(atKey, Double.NaN)
            if (!at.isFinite() || at < 0) return err("invalid_argument", "at_time must be a non-negative number")
        }
        val forDuration = if (durationKey != null && payload.has(durationKey) && !payload.isNull(durationKey)) payload.optDouble(durationKey, Double.NaN) else null
        if (forDuration != null && (!forDuration.isFinite() || forDuration <= 0)) {
            return err("invalid_argument", "for_duration must be a positive number")
        }
        try {
            if (box.paused) recorder.resume() else recorder.start()
        } catch (_: Throwable) {
            return err("permission_denied", "Microphone permission was denied")
        }
        box.recording = true
        box.paused = false
        box.startedAt = System.currentTimeMillis()
        if (forDuration != null) {
            box.limitMs = (forDuration * 1000).toLong()
            Handler(Looper.getMainLooper()).postDelayed({
                if (box.recording) stopRecorder(context, box)
            }, box.limitMs)
        }
        if (mode.allowsBackgroundRecording) startRecordingService(context)
        return ok(null)
    }

    private fun recorderPause(payloadJson: String): String {
        val box = recorder(payloadJson) ?: return recorderMissing(payloadJson)
        if (!box.recording) return err("not_allowed", "The recorder is not recording")
        try {
            box.recorder?.pause()
        } catch (_: Throwable) {
            return err("unavailable", "The recorder could not pause")
        }
        box.accumulated += System.currentTimeMillis() - box.startedAt
        box.recording = false
        box.paused = true
        return ok(null)
    }

    private fun recorderStop(context: Context, payloadJson: String): String {
        val box = recorder(payloadJson) ?: return recorderMissing(payloadJson)
        if (!box.prepared) return err("not_prepared", "The recorder has not been prepared")
        if (!box.recording && !box.paused) return err("not_allowed", "The recorder is not recording")
        stopRecorder(context, box)
        return ok(null)
    }

    private fun recorderStatus(payloadJson: String): String {
        val box = recorder(payloadJson) ?: return recorderMissing(payloadJson)
        var duration = box.accumulated
        if (box.recording) duration += System.currentTimeMillis() - box.startedAt
        val size = box.file?.takeIf { it.exists() }?.length() ?: 0L
        val metering = if (box.options.optBoolean("is_metering_enabled") && box.recording) {
            amplitudeToDb(box.recorder?.maxAmplitude ?: 0)
        } else JSONObject.NULL
        return ok(JSONObject()
            .put("can_record", box.prepared && !box.recording)
            .put("duration_millis", duration)
            .put("file_size", size)
            .put("is_recording", box.recording)
            .put("media_services_did_reset", false)
            .put("metering", metering)
            .put("url", box.file?.let { Uri.fromFile(it).toString() } ?: JSONObject.NULL))
    }

    private fun recorderInputs(context: Context, payloadJson: String): String {
        val box = recorder(payloadJson) ?: return recorderMissing(payloadJson)
        if (!box.prepared) return err("not_prepared", "The recorder has not been prepared")
        return ok(inputList(context))
    }

    private fun recorderCurrentInput(context: Context, payloadJson: String): String {
        val box = recorder(payloadJson) ?: return recorderMissing(payloadJson)
        if (!box.prepared) return err("not_prepared", "The recorder has not been prepared")
        val inputs = inputList(context)
        val uid = box.inputUid
        for (index in 0 until inputs.length()) {
            val item = inputs.getJSONObject(index)
            if (item.getString("uid") == uid) return ok(item)
        }
        return ok(inputs.getJSONObject(0))
    }

    private fun recorderSetInput(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = recorders[payload.optString("id")] ?: return missing(payload.opt("id"), "recorder")
        if (!box.prepared) return err("not_prepared", "The recorder has not been prepared")
        val uid = payload.optString("input_uid", "")
        if (uid.isEmpty()) return err("invalid_argument", "input_uid must be a string")
        val inputs = inputList(context)
        var found = false
        for (index in 0 until inputs.length()) if (inputs.getJSONObject(index).getString("uid") == uid) found = true
        if (!found) return err("invalid_argument", "input_uid is not an available input")
        if (Build.VERSION.SDK_INT < 28) return err("unavailable", "This Android version cannot select a recording input")
        val manager = context.getSystemService(AudioManager::class.java)
        val device = manager?.getDevices(AudioManager.GET_DEVICES_INPUTS)?.firstOrNull { it.id.toString() == uid }
        if (device == null || box.recorder?.setPreferredDevice(device) != true) {
            return err("unavailable", "The recording input could not be selected")
        }
        box.inputUid = uid
        return ok(null)
    }

    private fun streamStart(context: Context, payloadJson: String): String {
        val box = stream(payloadJson) ?: return streamMissing(payloadJson)
        if (box.streaming) return ok(null)
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            return err("permission_denied", "Microphone permission was denied")
        }
        val channel = if (box.channels == 2) AudioFormat.CHANNEL_IN_STEREO else AudioFormat.CHANNEL_IN_MONO
        val encoding = if (box.encoding == "int16") AudioFormat.ENCODING_PCM_16BIT else AudioFormat.ENCODING_PCM_FLOAT
        val min = AudioRecord.getMinBufferSize(box.sampleRate, channel, encoding)
        if (min <= 0) return err("unavailable", "This device cannot capture PCM audio")
        val record = try {
            AudioRecord(MediaRecorder.AudioSource.MIC, box.sampleRate, channel, encoding, min * 2)
        } catch (_: Throwable) {
            return err("unavailable", "The microphone stream could not start")
        }
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            return err("unavailable", "The microphone stream could not start")
        }
        try {
            record.startRecording()
        } catch (_: Throwable) {
            record.release()
            return err("permission_denied", "Microphone permission was denied")
        }
        box.record = record
        box.streaming = true
        box.deliveredChannels = box.channels
        box.deliveredRate = box.sampleRate
        box.startedAt = System.currentTimeMillis()
        box.thread = Thread {
            val bytes = ByteArray(min)
            while (box.streaming) {
                val read = record.read(bytes, 0, bytes.size)
                if (read > 0) {
                    val chunk = bytes.copyOf(read)
                    synchronized(box.buffers) {
                        box.buffers.put(JSONObject()
                            .put("channels", box.deliveredChannels)
                            .put("data", Base64.encodeToString(chunk, Base64.NO_WRAP))
                            .put("sample_rate", box.deliveredRate)
                            .put("timestamp", (System.currentTimeMillis() - box.startedAt) / 1000.0))
                        box.fileBytes?.write(chunk)
                    }
                }
            }
        }
        box.thread?.start()
        return ok(null)
    }

    private fun streamStop(context: Context, payloadJson: String): String {
        val box = stream(payloadJson) ?: return streamMissing(payloadJson)
        if (box.file != null) closeStreamFile(box)
        releaseStream(box)
        if (mode.allowsBackgroundRecording) context.stopService(Intent(context, AudioRecordingService::class.java))
        return ok(null)
    }

    private fun streamStartFile(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val box = streams[payload.optString("id")] ?: return missing(payload.opt("id"), "stream")
        if (!box.streaming) return err("not_allowed", "The stream is not capturing")
        if (box.file != null) return err("not_allowed", "A file recording is already in progress")
        val format = if (payload.has("format")) payload.optString("format") else "wav"
        if (format != "wav" && format != "pcm") return err("invalid_argument", "format must be wav or pcm")
        val directory = if (payload.has("directory")) payload.optString("directory") else "cache"
        if (directory != "cache" && directory != "document") return err("invalid_argument", "directory must be cache or document")
        val file = if (payload.optString("uri").isNotEmpty()) File(Uri.parse(payload.optString("uri")).path ?: return err("invalid_argument", "uri must be a file URI"))
        else recordingFile(context, UUID.randomUUID().toString(), if (format == "wav") ".wav" else ".pcm", directory)
            ?: return err("unavailable", "The recording file could not be created")
        box.file = file
        box.fileFormat = format
        box.fileBytes = FileOutputStream(file)
        return ok(JSONObject().put("uri", Uri.fromFile(file).toString()))
    }

    private fun streamStopFile(payloadJson: String): String {
        val box = stream(payloadJson) ?: return streamMissing(payloadJson)
        if (box.file == null) return err("not_allowed", "No file recording is in progress")
        return ok(closeStreamFile(box))
    }

    private fun streamStatus(payloadJson: String): String {
        val box = stream(payloadJson) ?: return streamMissing(payloadJson)
        return ok(JSONObject()
            .put("is_streaming", box.streaming)
            .put("channels", if (box.streaming) box.deliveredChannels else 0)
            .put("sample_rate", if (box.streaming) box.deliveredRate else 0))
    }

    private fun streamBuffers(payloadJson: String): String {
        val box = stream(payloadJson) ?: return streamMissing(payloadJson)
        val buffers = synchronized(box.buffers) {
            val copy = box.buffers
            box.buffers = JSONArray()
            copy
        }
        return ok(buffers)
    }

    private fun setLock(context: Context, payloadJson: String, kind: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        if (!owns(kind, payload.optString("id"))) return missing(payload.opt("id"), kind)
        if (!payload.has("active") || payload.get("active") !is Boolean) return err("invalid_argument", "active must be a boolean")
        if (payload.getBoolean("active") && mode.interruption != "do_not_mix" && mode.interruption != "do_not_mix_persistent") {
            return err("not_allowed", "Lock screen controls need interruption_mode do_not_mix or do_not_mix_persistent")
        }
        if (!payload.getBoolean("active")) {
            if (lockKind == kind && lockId == payload.optString("id")) clearLockOwner(context)
            return ok(null)
        }
        lockKind = kind
        lockId = payload.optString("id")
        startPlaybackService(context)
        return ok(null)
    }

    private fun updateLock(payloadJson: String, kind: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        if (!owns(kind, payload.optString("id"))) return missing(payload.opt("id"), kind)
        if (payload.optJSONObject("metadata") == null) return err("invalid_argument", "metadata must be an object")
        return ok(null)
    }

    private fun clearLock(payloadJson: String, kind: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        if (!owns(kind, payload.optString("id"))) return missing(payload.opt("id"), kind)
        return ok(null)
    }

    private fun ensurePlayer(context: Context, box: PlayerBox): ExoPlayer? {
        if (box.player != null) return box.player
        box.player = try {
            ExoPlayer.Builder(context).build().also { player ->
                player.setPlaybackSpeed(box.rate)
                player.volume = if (box.muted) 0f else box.volume
                player.repeatMode = if (box.loop) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
                player.addListener(object : Player.Listener {
                    override fun onPlaybackStateChanged(playbackState: Int) {
                        if (playbackState == Player.STATE_ENDED && !box.loop) {
                            box.playing = false
                            box.didJustFinish = true
                        }
                    }
                })
            }
        } catch (_: Throwable) {
            null
        }
        return box.player
    }

    private fun ensurePlaylist(context: Context, box: PlaylistBox): ExoPlayer? {
        if (box.player != null) return box.player
        box.player = try {
            ExoPlayer.Builder(context).build().also { player ->
                player.addListener(object : Player.Listener {
                    override fun onPlaybackStateChanged(playbackState: Int) {
                        if (playbackState == Player.STATE_ENDED) playlistEnded(box)
                    }
                })
            }
        } catch (_: Throwable) {
            null
        }
        return box.player
    }

    private fun loadPlayerItem(context: Context, box: PlayerBox, player: ExoPlayer) {
        val source = box.source ?: return
        if (box.loaded) return
        val uri = resolveUri(context, source, box.downloadFirst)
        player.setMediaItem(MediaItem.fromUri(uri))
        player.prepare()
        box.loaded = true
    }

    private fun loadPlaylistItem(player: ExoPlayer, box: PlaylistBox) {
        val source = box.sources.getOrNull(box.index) ?: return
        player.setMediaItem(MediaItem.fromUri(source.uri))
        player.prepare()
    }

    private fun playlistEnded(box: PlaylistBox) {
        if (box.loop == "single") {
            box.player?.seekTo(0)
            if (box.playing) box.player?.play()
            return
        }
        val previous = box.index
        if (box.index + 1 < box.sources.size) {
            box.index += 1
            box.events.put(JSONObject().put("current_index", box.index).put("previous_index", previous))
            box.player?.let { loadPlaylistItem(it, box) }
            if (box.playing) box.player?.play()
            return
        }
        if (box.loop == "all" && box.sources.isNotEmpty()) {
            box.index = 0
            box.events.put(JSONObject().put("current_index", 0).put("previous_index", previous))
            box.player?.let { loadPlaylistItem(it, box) }
            if (box.playing) box.player?.play()
            return
        }
        box.playing = false
        box.didJustFinish = true
    }

    private fun resolveUri(context: Context, source: Source, downloadFirst: Boolean): String {
        if (!downloadFirst) return source.uri
        return try {
            val file = File(context.cacheDir, "audio-${source.uri.hashCode()}.bin")
            java.net.URL(source.uri).openStream().use { input -> file.outputStream().use { input.copyTo(it) } }
            Uri.fromFile(file).toString()
        } catch (_: Throwable) {
            source.uri
        }
    }

    private fun pausePlayer(box: PlayerBox) {
        box.playing = false
        box.player?.pause()
    }

    private fun pausePlaylist(box: PlaylistBox) {
        box.playing = false
        box.player?.pause()
    }

    private fun buildRecorder(context: Context, options: JSONObject, file: File): MediaRecorder {
        val android = options.optJSONObject("android")
        val recorder = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
        recorder.setAudioSource(audioSource(android?.optString("audio_source")))
        recorder.setOutputFormat(outputFormat(android?.optString("output_format")))
        recorder.setAudioEncoder(audioEncoder(android?.optString("audio_encoder")))
        val sampleRate = options.optInt("sample_rate", android?.optInt("sample_rate") ?: 0)
        val channels = options.optInt("number_of_channels", 0)
        val bitRate = options.optInt("bit_rate", 0)
        if (sampleRate > 0) recorder.setAudioSamplingRate(sampleRate)
        if (channels > 0) recorder.setAudioChannels(channels)
        if (bitRate > 0) recorder.setAudioEncodingBitRate(bitRate)
        val max = android?.optLong("max_file_size") ?: 0L
        if (max > 0) recorder.setMaxFileSize(max)
        recorder.setOutputFile(file.absolutePath)
        recorder.prepare()
        return recorder
    }

    private fun stopRecorder(context: Context, box: RecorderBox) {
        if (box.recording) box.accumulated += System.currentTimeMillis() - box.startedAt
        try {
            box.recorder?.stop()
        } catch (_: Throwable) {
            /* MediaRecorder.stop throws if start never produced data. The file URI is still reported. */
        }
        box.recorder?.release()
        box.recorder = null
        box.recording = false
        box.paused = false
        context.stopService(Intent(context, AudioRecordingService::class.java))
    }

    private fun releaseStream(box: StreamBox) {
        box.streaming = false
        try {
            box.record?.stop()
        } catch (_: Throwable) {
        }
        box.record?.release()
        box.record = null
        box.thread?.join(500)
        box.thread = null
    }

    private fun closeStreamFile(box: StreamBox): JSONObject {
        val file = box.file
        val format = box.fileFormat
        synchronized(box.buffers) {
            box.fileBytes?.flush()
            box.fileBytes?.close()
            box.fileBytes = null
        }
        box.file = null
        val pcmSize = file?.length() ?: 0L
        if (format == "wav" && file != null) {
            val pcm = file.readBytes()
            file.writeBytes(wavHeader(pcm.size, box.deliveredChannels, box.deliveredRate, box.encoding) + pcm)
        }
        val bytesPerSample = if (box.encoding == "int16") 2 else 4
        val channels = max(box.deliveredChannels, 1)
        val rate = max(box.deliveredRate, 1)
        val duration = pcmSize.toDouble() / (bytesPerSample * channels * rate)
        return JSONObject()
            .put("uri", file?.let { Uri.fromFile(it).toString() } ?: "")
            .put("channels", channels)
            .put("duration", duration)
            .put("encoding", box.encoding)
            .put("sample_rate", rate)
            .put("size", file?.length() ?: 0L)
    }

    private fun inputList(context: Context): JSONArray {
        val manager = context.getSystemService(AudioManager::class.java)
        val devices = manager?.getDevices(AudioManager.GET_DEVICES_INPUTS).orEmpty()
        val array = JSONArray()
        if (devices.isEmpty()) {
            array.put(JSONObject().put("name", "Microphone").put("type", "microphone").put("uid", "default"))
            return array
        }
        for (device in devices) {
            array.put(JSONObject()
                .put("name", device.productName?.toString() ?: "Microphone")
                .put("type", device.type.toString())
                .put("uid", device.id.toString()))
        }
        return array
    }

    private fun applyFocus(context: Context) {
        val manager = context.getSystemService(AudioManager::class.java) ?: return
        val gain = when (mode.interruption) {
            "duck_others" -> AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
            "do_not_mix" -> AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
            "do_not_mix_persistent" -> AudioManager.AUDIOFOCUS_GAIN
            else -> 0
        }
        if (gain == 0) {
            @Suppress("DEPRECATION")
            manager.abandonAudioFocus(null)
            return
        }
        if (Build.VERSION.SDK_INT >= 26) {
            val request = android.media.AudioFocusRequest.Builder(gain)
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .build()
            manager.requestAudioFocus(request)
        } else {
            @Suppress("DEPRECATION")
            manager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, gain)
        }
    }

    private fun applyRoute(context: Context) {
        val manager = context.getSystemService(AudioManager::class.java) ?: return
        try {
            manager.mode = if (mode.earpiece) AudioManager.MODE_IN_COMMUNICATION else AudioManager.MODE_NORMAL
            manager.isSpeakerphoneOn = !mode.earpiece
        } catch (_: Throwable) {
        }
    }

    private fun silentBlocks(context: Context): Boolean {
        if (mode.playsInSilentMode) return false
        val manager = context.getSystemService(AudioManager::class.java) ?: return false
        return manager.ringerMode == AudioManager.RINGER_MODE_SILENT || manager.ringerMode == AudioManager.RINGER_MODE_VIBRATE
    }

    private fun startService(context: Context, intent: Intent) {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    private fun startPlaybackService(context: Context) {
        if (!mode.shouldPlayInBackground) return
        try {
            startService(context, Intent(context, AudioPlaybackService::class.java))
        } catch (_: Throwable) {
        }
    }

    private fun startRecordingService(context: Context) {
        try {
            startService(context, Intent(context, AudioRecordingService::class.java))
        } catch (_: Throwable) {
        }
    }

    private fun clearLockOwner(context: Context) {
        lockKind = null
        lockId = null
        if (!mode.shouldPlayInBackground) {
            context.stopService(Intent(context, AudioPlaybackService::class.java))
        }
    }

    private fun recordingFile(context: Context, fileName: String?, ext: String, directory: String): File? {
        val root = if (directory == "document") context.getExternalFilesDir(null) ?: context.filesDir else context.cacheDir
        val folder = File(root, "Audio")
        if (!folder.exists() && !folder.mkdirs()) return null
        val suffix = if (ext.startsWith(".")) ext else ".$ext"
        return File(folder, (fileName ?: UUID.randomUUID().toString()) + suffix)
    }

    private fun audioSource(name: String?): Int = when (name) {
        "camcorder" -> MediaRecorder.AudioSource.CAMCORDER
        "mic" -> MediaRecorder.AudioSource.MIC
        "unprocessed" -> if (Build.VERSION.SDK_INT >= 24) MediaRecorder.AudioSource.UNPROCESSED else MediaRecorder.AudioSource.DEFAULT
        "voice_communication" -> MediaRecorder.AudioSource.VOICE_COMMUNICATION
        "voice_performance" -> if (Build.VERSION.SDK_INT >= 29) MediaRecorder.AudioSource.VOICE_PERFORMANCE else MediaRecorder.AudioSource.MIC
        "voice_recognition" -> MediaRecorder.AudioSource.VOICE_RECOGNITION
        "remote_submix" -> MediaRecorder.AudioSource.REMOTE_SUBMIX
        else -> MediaRecorder.AudioSource.MIC
    }

    private fun outputFormat(name: String?): Int = when (name) {
        "3gp" -> MediaRecorder.OutputFormat.THREE_GPP
        "amrnb" -> MediaRecorder.OutputFormat.AMR_NB
        "amrwb" -> MediaRecorder.OutputFormat.AMR_WB
        "aac_adts" -> MediaRecorder.OutputFormat.AAC_ADTS
        "mpeg2ts" -> MediaRecorder.OutputFormat.MPEG_2_TS
        "webm" -> MediaRecorder.OutputFormat.WEBM
        else -> MediaRecorder.OutputFormat.MPEG_4
    }

    private fun audioEncoder(name: String?): Int = when (name) {
        "amr_nb" -> MediaRecorder.AudioEncoder.AMR_NB
        "amr_wb" -> MediaRecorder.AudioEncoder.AMR_WB
        "he_aac" -> MediaRecorder.AudioEncoder.HE_AAC
        "aac_eld" -> MediaRecorder.AudioEncoder.AAC_ELD
        else -> MediaRecorder.AudioEncoder.AAC
    }

    private fun amplitudeToDb(amplitude: Int): Double {
        if (amplitude <= 0) return -160.0
        return 20.0 * kotlin.math.log10(amplitude / 32767.0)
    }

    private fun player(payloadJson: String): PlayerBox? {
        val id = parse(payloadJson)?.optString("id") ?: return null
        return players[id]
    }

    private fun playlist(payloadJson: String): PlaylistBox? {
        val id = parse(payloadJson)?.optString("id") ?: return null
        return playlists[id]
    }

    private fun recorder(payloadJson: String): RecorderBox? {
        val id = parse(payloadJson)?.optString("id") ?: return null
        return recorders[id]
    }

    private fun stream(payloadJson: String): StreamBox? {
        val id = parse(payloadJson)?.optString("id") ?: return null
        return streams[id]
    }

    private fun playerMissing(payloadJson: String): String = missing(parse(payloadJson)?.opt("id"), "player")
    private fun playlistMissing(payloadJson: String): String = missing(parse(payloadJson)?.opt("id"), "playlist")
    private fun recorderMissing(payloadJson: String): String = missing(parse(payloadJson)?.opt("id"), "recorder")
    private fun streamMissing(payloadJson: String): String = missing(parse(payloadJson)?.opt("id"), "stream")

    private fun owns(kind: String, id: String): Boolean = if (kind == "player") players.containsKey(id) else playlists.containsKey(id)

    private fun missing(id: Any?, kind: String): String {
        val text = id as? String
        if (text.isNullOrEmpty()) return err("invalid_argument", "id must be a string")
        return err("not_found", "Unknown $kind '$text'")
    }

    private fun badFileName(name: String): Boolean = name.contains('/') || name.contains('\\') || name.contains("..")

    private suspend fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        return suspendCancellableCoroutine { continuation ->
            Handler(Looper.getMainLooper()).post {
                if (continuation.isActive) continuation.resume(block())
            }
        }
    }

    private fun parse(payloadJson: String): JSONObject? {
        val trimmed = payloadJson.trim()
        if (trimmed.isEmpty()) return JSONObject()
        return runCatching { JSONObject(trimmed) }.getOrNull()
    }

    private fun badPayload(): String = err("invalid_argument", "audio payload is not JSON")

    private fun permission(status: String, canAsk: Boolean): String = ok(JSONObject()
        .put("granted", status == "granted")
        .put("status", status)
        .put("can_ask_again", canAsk)
        .put("expires", "never"))

    private fun ok(data: Any?): String = JSONObject().put("ok", true).put("data", data ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

private class Mode {
    var allowsBackgroundRecording = false
    var allowsRecording = false
    var interruption = "mix_with_others"
    var playsInSilentMode = true
    var shouldPlayInBackground = false
    var earpiece = false
}

private data class Source(val uri: String, val headers: Map<String, String>, val name: String?)

private fun readSource(value: Any?): Source? {
    if (value is Number) return null
    if (value is String) return if (value.isEmpty()) null else Source(value, emptyMap(), null)
    val objectValue = value as? JSONObject ?: return null
    val uri = objectValue.optString("uri", "")
    if (uri.isEmpty()) return null
    val headers = linkedMapOf<String, String>()
    val raw = objectValue.optJSONObject("headers")
    raw?.keys()?.forEach { key -> headers[key] = raw.optString(key) }
    val name = objectValue.optString("name", "").ifEmpty { null }
    return Source(uri, headers, name)
}

private class PlayerBox(val id: String) {
    var source: Source? = null
    var player: ExoPlayer? = null
    var volume = 1f
    var muted = false
    var loop = false
    var rate = 1f
    var shouldCorrectPitch = true
    var playing = false
    var didJustFinish = false
    var error: String? = null
    var sampling = false
    var downloadFirst = false
    var loaded = false
    var positionMs = 0L
}

private class PlaylistBox(val id: String) {
    var sources = mutableListOf<Source>()
    var index = 0
    var loop = "none"
    var volume = 1f
    var muted = false
    var rate = 1f
    var playing = false
    var didJustFinish = false
    var events = JSONArray()
    var player: ExoPlayer? = null
}

private class RecorderBox(val id: String, var options: JSONObject) {
    var prepared = false
    var recording = false
    var paused = false
    var recorder: MediaRecorder? = null
    var file: File? = null
    var inputUid: String? = null
    var startedAt = 0L
    var accumulated = 0L
    var limitMs = 0L
}

private class StreamBox(val id: String, val channels: Int, val sampleRate: Int, val encoding: String) {
    var streaming = false
    var record: AudioRecord? = null
    var thread: Thread? = null
    var buffers = JSONArray()
    var deliveredChannels = 0
    var deliveredRate = 0
    var startedAt = 0L
    var file: File? = null
    var fileFormat = "wav"
    var fileBytes: FileOutputStream? = null
}

private fun wavHeader(dataSize: Int, channels: Int, sampleRate: Int, encoding: String): ByteArray {
    val bytesPerSample = if (encoding == "int16") 2 else 4
    val header = ByteArray(44)
    header[0] = 'R'.code.toByte(); header[1] = 'I'.code.toByte(); header[2] = 'F'.code.toByte(); header[3] = 'F'.code.toByte()
    writeU32(header, 4, 36 + dataSize)
    "WAVE".forEachIndexed { index, char -> header[8 + index] = char.code.toByte() }
    "fmt ".forEachIndexed { index, char -> header[12 + index] = char.code.toByte() }
    writeU32(header, 16, 16)
    writeU16(header, 20, if (encoding == "int16") 1 else 3)
    writeU16(header, 22, channels)
    writeU32(header, 24, sampleRate)
    writeU32(header, 28, sampleRate * channels * bytesPerSample)
    writeU16(header, 32, channels * bytesPerSample)
    writeU16(header, 34, bytesPerSample * 8)
    "data".forEachIndexed { index, char -> header[36 + index] = char.code.toByte() }
    writeU32(header, 40, dataSize)
    return header
}

private fun writeU16(data: ByteArray, offset: Int, value: Int) {
    data[offset] = (value and 0xff).toByte()
    data[offset + 1] = ((value shr 8) and 0xff).toByte()
}

private fun writeU32(data: ByteArray, offset: Int, value: Int) {
    data[offset] = (value and 0xff).toByte()
    data[offset + 1] = ((value shr 8) and 0xff).toByte()
    data[offset + 2] = ((value shr 16) and 0xff).toByte()
    data[offset + 3] = ((value shr 24) and 0xff).toByte()
}
