import AVFoundation
import Foundation
import MediaPlayer

/// Host plugin for `geeknative_audio`. One `invoke` entry, same JSON envelope as a native module.
public enum AudioPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await AudioHost.shared.invoke(method: method, payloadJson: payloadJson)
    }
}

@MainActor
private final class AudioHost {
    static let shared = AudioHost()

    private var active = true
    private var mode = Mode()
    private var preloaded: [String: Double] = [:]
    private var players: [String: PlayerBox] = [:]
    private var playlists: [String: PlaylistBox] = [:]
    private var recorders: [String: RecorderBox] = [:]
    private var streams: [String: StreamBox] = [:]
    private var lockOwner: LockOwner?
    private var seq = 0

    func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "set_is_audio_active":
            return setActive(payloadJson)
        case "set_audio_mode":
            return setMode(payloadJson)
        case "request_recording_permissions":
            return await requestRecording()
        case "get_recording_permissions":
            return recordingStatus()
        case "request_notification_permissions":
            return envelope(error: "unavailable", message: "Notification permission is Android only")
        case "preload":
            return preload(payloadJson)
        case "clear_preloaded_source":
            return clearPreloaded(payloadJson)
        case "clear_all_preloaded_sources":
            preloaded.removeAll()
            return envelope(data: NSNull())
        case "get_preloaded_sources":
            return envelope(data: Array(preloaded.keys))
        case "create_audio_player":
            return await createPlayer(payloadJson)
        case "create_audio_playlist":
            return createPlaylist(payloadJson)
        case "create_audio_recorder":
            return createRecorder(payloadJson)
        case "create_audio_stream":
            return createStream(payloadJson)
        case "player_play":
            return playerPlay(payloadJson)
        case "player_pause":
            return playerPause(payloadJson)
        case "player_replace":
            return await playerReplace(payloadJson)
        case "player_seek_to", "player_set_current_time":
            return await playerSeek(payloadJson)
        case "player_set_playback_rate":
            return playerRate(payloadJson)
        case "player_remove":
            return playerRemove(payloadJson)
        case "player_clear_lock_screen_controls":
            return clearLock(payloadJson, kind: "player")
        case "player_set_active_for_lock_screen":
            return setLock(payloadJson, kind: "player")
        case "player_update_lock_screen_metadata":
            return updateLock(payloadJson, kind: "player")
        case "player_set_volume":
            return playerVolume(payloadJson)
        case "player_set_muted":
            return playerMuted(payloadJson)
        case "player_set_loop":
            return playerLoop(payloadJson)
        case "player_set_should_correct_pitch":
            return playerPitch(payloadJson)
        case "player_get_status":
            return playerStatus(payloadJson)
        case "player_take_samples":
            return await playerSamples(payloadJson)
        case "playlist_add":
            return playlistAdd(payloadJson)
        case "playlist_insert":
            return playlistInsert(payloadJson)
        case "playlist_remove":
            return playlistRemove(payloadJson)
        case "playlist_clear":
            return playlistClear(payloadJson)
        case "playlist_next":
            return playlistMove(payloadJson, direction: 1)
        case "playlist_previous":
            return playlistMove(payloadJson, direction: -1)
        case "playlist_skip_to":
            return playlistSkip(payloadJson)
        case "playlist_play":
            return playlistPlay(payloadJson)
        case "playlist_pause":
            return playlistPause(payloadJson)
        case "playlist_seek_to":
            return await playlistSeek(payloadJson)
        case "playlist_set_volume":
            return playlistVolume(payloadJson)
        case "playlist_set_muted":
            return playlistMuted(payloadJson)
        case "playlist_set_loop":
            return playlistLoop(payloadJson)
        case "playlist_set_playback_rate":
            return playlistRate(payloadJson)
        case "playlist_destroy":
            return playlistDestroy(payloadJson)
        case "playlist_clear_lock_screen_controls":
            return clearLock(payloadJson, kind: "playlist")
        case "playlist_set_active_for_lock_screen":
            return setLock(payloadJson, kind: "playlist")
        case "playlist_update_lock_screen_metadata":
            return updateLock(payloadJson, kind: "playlist")
        case "playlist_get_status":
            return playlistStatus(payloadJson)
        case "playlist_take_events":
            return playlistEvents(payloadJson)
        case "recorder_prepare":
            return recorderPrepare(payloadJson)
        case "recorder_record":
            return recorderRecord(payloadJson, atKey: "at_time", durationKey: "for_duration")
        case "recorder_pause":
            return recorderPause(payloadJson)
        case "recorder_stop":
            return recorderStop(payloadJson)
        case "recorder_get_status":
            return recorderStatus(payloadJson)
        case "recorder_get_available_inputs":
            return recorderInputs(payloadJson)
        case "recorder_get_current_input":
            return recorderCurrentInput(payloadJson)
        case "recorder_set_input":
            return recorderSetInput(payloadJson)
        case "recorder_record_for_duration":
            return recorderRecord(payloadJson, atKey: nil, durationKey: "seconds")
        case "recorder_start_recording_at_time":
            return recorderRecord(payloadJson, atKey: "seconds", durationKey: nil)
        case "stream_start":
            return streamStart(payloadJson)
        case "stream_stop":
            return streamStop(payloadJson)
        case "stream_start_file_recording":
            return streamStartFile(payloadJson)
        case "stream_stop_file_recording":
            return streamStopFile(payloadJson)
        case "stream_get_status":
            return streamStatus(payloadJson)
        case "stream_take_buffers":
            return streamBuffers(payloadJson)
        default:
            return envelope(error: "method_not_found", message: "Unknown audio method '\(method)'")
        }
    }

    private func nextId(_ prefix: String) -> String {
        seq += 1
        return "\(prefix)\(seq)"
    }

    private func setActive(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let active = jsonBool(payload["active"]) else {
            return envelope(error: "invalid_argument", message: "active must be a boolean")
        }
        self.active = active
        if !active {
            for player in players.values { pausePlayer(player) }
            for list in playlists.values { pausePlaylist(list) }
        }
        return envelope(data: NSNull())
    }

    private func setMode(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        let modes = ["mix_with_others", "do_not_mix", "do_not_mix_persistent", "duck_others"]
        if let mode = payload["interruption_mode"] as? String, !modes.contains(mode) {
            return envelope(error: "invalid_argument", message: "interruption_mode is not a known mode")
        }
        if let mode = payload["interruption_mode_android"] as? String, !modes.contains(mode) {
            return envelope(error: "invalid_argument", message: "interruption_mode_android is not a known mode")
        }
        for key in ["allows_background_recording", "allows_recording", "plays_in_silent_mode", "should_play_in_background", "should_route_through_earpiece"] {
            if payload[key] != nil, jsonBool(payload[key]) == nil {
                return envelope(error: "invalid_argument", message: "\(key) must be a boolean")
            }
        }
        if let mode = payload["interruption_mode"] as? String {
            self.mode.interruption = mode
        } else if let mode = payload["interruption_mode_android"] as? String {
            self.mode.interruption = mode
        }
        if let value = jsonBool(payload["allows_background_recording"]) { mode.allowsBackgroundRecording = value }
        if let value = jsonBool(payload["allows_recording"]) { mode.allowsRecording = value }
        if let value = jsonBool(payload["plays_in_silent_mode"]) { mode.playsInSilentMode = value }
        if let value = jsonBool(payload["should_play_in_background"]) { mode.shouldPlayInBackground = value }
        if let value = jsonBool(payload["should_route_through_earpiece"]) { mode.earpiece = value }
        applySession()
        return envelope(data: NSNull())
    }

    private func applySession() {
        let session = AVAudioSession.sharedInstance()
        var options: AVAudioSession.CategoryOptions = []
        if mode.interruption == "mix_with_others" { options.insert(.mixWithOthers) }
        if mode.interruption == "duck_others" { options.insert(.duckOthers) }
        let category: AVAudioSession.Category
        if mode.allowsRecording || mode.earpiece {
            category = .playAndRecord
            if !mode.earpiece { options.insert(.defaultToSpeaker) }
        } else if mode.playsInSilentMode {
            category = .playback
        } else {
            category = .ambient
        }
        try? session.setCategory(category, mode: .default, options: options)
        try? session.setActive(true)
    }

    private func requestRecording() async -> String {
        let granted = await withCheckedContinuation { continuation in
            AVAudioApplication.requestRecordPermission { continuation.resume(returning: $0) }
        }
        return granted
            ? permission("granted", canAsk: true)
            : permission("denied", canAsk: AVAudioApplication.shared.recordPermission != .denied)
    }

    private func recordingStatus() -> String {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            return permission("granted", canAsk: true)
        case .denied:
            return permission("denied", canAsk: false)
        case .undetermined:
            return permission("undetermined", canAsk: true)
        @unknown default:
            return permission("undetermined", canAsk: true)
        }
    }

    private func preload(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let source = readSource(payload["source"]) else {
            return envelope(error: "invalid_argument", message: "audio source needs a uri")
        }
        if let duration = jsonDouble(payload["preferred_forward_buffer_duration"]), duration < 0 || !duration.isFinite {
            return envelope(error: "invalid_argument", message: "preferred_forward_buffer_duration must be a non-negative number")
        }
        let duration = jsonDouble(payload["preferred_forward_buffer_duration"]) ?? 10
        if !duration.isFinite || duration < 0 {
            return envelope(error: "invalid_argument", message: "preferred_forward_buffer_duration must be a non-negative number")
        }
        preloaded[source.uri] = duration
        return envelope(data: NSNull())
    }

    private func clearPreloaded(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let source = readSource(payload["source"]) else {
            return envelope(error: "invalid_argument", message: "audio source needs a uri")
        }
        preloaded.removeValue(forKey: source.uri)
        return envelope(data: NSNull())
    }

    private func createPlayer(_ payloadJson: String) async -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        let source = payload["source"] == nil || payload["source"] is NSNull ? nil : readSource(payload["source"])
        if payload["source"] != nil, !(payload["source"] is NSNull), source == nil {
            return envelope(error: "invalid_argument", message: "audio source needs a uri")
        }
        if let options = payload["options"] as? [String: Any], let origin = options["cross_origin"] as? String,
           origin != "anonymous", origin != "use_credentials" {
            return envelope(error: "invalid_argument", message: "cross_origin must be anonymous or use_credentials")
        }
        let id = nextId("player")
        let box = PlayerBox(id: id)
        let options = payload["options"] as? [String: Any] ?? [:]
        box.allowsExternalPlayback = jsonBool(options["allows_external_playback"]) ?? true
        box.downloadFirst = jsonBool(options["download_first"]) ?? false
        box.player.allowsExternalPlayback = box.allowsExternalPlayback
        players[id] = box
        if let source {
            await load(source, into: box)
        }
        return envelope(data: ["id": id])
    }

    private func createPlaylist(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        let options = payload["options"] as? [String: Any] ?? payload
        var sources: [Source] = []
        if let raw = options["sources"] {
            guard let list = raw as? [Any] else {
                return envelope(error: "invalid_argument", message: "sources must be a list")
            }
            for item in list {
                guard let source = readSource(item) else {
                    return envelope(error: "invalid_argument", message: "audio source needs a uri")
                }
                sources.append(source)
            }
        }
        let loop = options["loop"] as? String ?? "none"
        guard ["none", "single", "all"].contains(loop) else {
            return envelope(error: "invalid_argument", message: "loop must be none, single, or all")
        }
        let id = nextId("playlist")
        let box = PlaylistBox(id: id)
        box.sources = sources
        box.loop = loop
        playlists[id] = box
        applyPlaylistItem(box)
        return envelope(data: ["id": id])
    }

    private func createRecorder(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        if let name = payload["file_name"] as? String, badFileName(name) {
            return envelope(error: "invalid_argument", message: "file_name cannot contain a path")
        }
        let id = nextId("recorder")
        let box = RecorderBox(id: id)
        box.options = payload
        recorders[id] = box
        return envelope(data: ["id": id])
    }

    private func createStream(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        let channels = jsonInt(payload["channels"]) ?? 1
        let sampleRate = jsonInt(payload["sample_rate"]) ?? 48000
        let encoding = payload["encoding"] as? String ?? "float32"
        guard channels == 1 || channels == 2 else {
            return envelope(error: "invalid_argument", message: "channels must be 1 or 2")
        }
        guard sampleRate > 0 else {
            return envelope(error: "invalid_argument", message: "sample_rate must be a positive number")
        }
        guard encoding == "float32" || encoding == "int16" else {
            return envelope(error: "invalid_argument", message: "encoding must be float32 or int16")
        }
        let id = nextId("stream")
        let box = StreamBox(id: id)
        box.channels = channels
        box.sampleRate = sampleRate
        box.encoding = encoding
        streams[id] = box
        return envelope(data: ["id": id])
    }

    private func playerPlay(_ payloadJson: String) -> String {
        guard let box = player(payloadJson) else { return playerMissing(payloadJson) }
        guard active else { return envelope(error: "not_allowed", message: "Audio is inactive") }
        box.player.playImmediately(atRate: box.rate == 0 ? 1 : box.rate)
        box.playing = true
        box.didJustFinish = false
        return envelope(data: NSNull())
    }

    private func playerPause(_ payloadJson: String) -> String {
        guard let box = player(payloadJson) else { return playerMissing(payloadJson) }
        pausePlayer(box)
        return envelope(data: NSNull())
    }

    private func playerReplace(_ payloadJson: String) async -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let source = readSource(payload["source"]) else {
            return envelope(error: "invalid_argument", message: "audio source needs a uri")
        }
        box.didJustFinish = false
        box.error = nil
        await load(source, into: box)
        return envelope(data: NSNull())
    }

    private func playerSeek(_ payloadJson: String) async -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let seconds = jsonDouble(payload["seconds"]), seconds.isFinite, seconds >= 0 else {
            return envelope(error: "invalid_argument", message: "seconds must be a non-negative number")
        }
        let before = jsonDouble(payload["tolerance_millis_before"]).map { CMTime(seconds: $0 / 1000, preferredTimescale: 1000) } ?? .positiveInfinity
        let after = jsonDouble(payload["tolerance_millis_after"]).map { CMTime(seconds: $0 / 1000, preferredTimescale: 1000) } ?? .positiveInfinity
        await withCheckedContinuation { continuation in
            box.player.seek(to: CMTime(seconds: seconds, preferredTimescale: 1000), toleranceBefore: before, toleranceAfter: after) { _ in
                continuation.resume()
            }
        }
        box.didJustFinish = false
        return envelope(data: NSNull())
    }

    private func playerRate(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let rate = jsonDouble(payload["rate"]), rate.isFinite, rate >= 0, rate <= 2 else {
            return envelope(error: "invalid_argument", message: "rate must be from 0.0 to 2.0")
        }
        if let quality = payload["pitch_correction_quality"] as? String, !["low", "medium", "high"].contains(quality) {
            return envelope(error: "invalid_argument", message: "pitch_correction_quality must be low, medium, or high")
        }
        box.rate = Float(rate)
        box.player.rate = box.playing ? box.rate : 0
        return envelope(data: NSNull())
    }

    private func playerRemove(_ payloadJson: String) -> String {
        guard let box = player(payloadJson) else { return playerMissing(payloadJson) }
        pausePlayer(box)
        box.player.replaceCurrentItem(with: nil)
        if lockOwner?.kind == "player", lockOwner?.id == box.id { clearNowPlaying() }
        players.removeValue(forKey: box.id)
        return envelope(data: NSNull())
    }

    private func playerVolume(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let volume = jsonDouble(payload["volume"]), volume.isFinite, volume >= 0, volume <= 1 else {
            return envelope(error: "invalid_argument", message: "volume must be from 0.0 to 1.0")
        }
        box.volume = Float(volume)
        box.player.volume = box.volume
        return envelope(data: NSNull())
    }

    private func playerMuted(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let muted = jsonBool(payload["muted"]) else {
            return envelope(error: "invalid_argument", message: "muted must be a boolean")
        }
        box.muted = muted
        box.player.isMuted = muted
        return envelope(data: NSNull())
    }

    private func playerLoop(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let loop = jsonBool(payload["loop"]) else {
            return envelope(error: "invalid_argument", message: "loop must be a boolean")
        }
        box.loop = loop
        return envelope(data: NSNull())
    }

    private func playerPitch(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = players[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "player") }
        guard let value = jsonBool(payload["should_correct_pitch"]) else {
            return envelope(error: "invalid_argument", message: "should_correct_pitch must be a boolean")
        }
        box.shouldCorrectPitch = value
        return envelope(data: NSNull())
    }

    private func playerStatus(_ payloadJson: String) -> String {
        guard let box = player(payloadJson) else { return playerMissing(payloadJson) }
        let item = box.player.currentItem
        let duration = item?.duration.seconds ?? 0
        let finished = box.didJustFinish
        box.didJustFinish = false
        let waiting = box.player.timeControlStatus == .waitingToPlayAtSpecifiedRate
        let playing = box.player.timeControlStatus == .playing || (box.playing && item == nil)
        if item != nil { box.playing = box.player.timeControlStatus == .playing }
        let loaded = item == nil || item?.status == .readyToPlay
        return envelope(data: [
            "id": box.id,
            "current_time": finite(box.player.currentTime().seconds),
            "duration": finite(duration),
            "playing": playing,
            "loop": box.loop,
            "mute": box.muted,
            "playback_rate": Double(box.rate),
            "should_correct_pitch": box.shouldCorrectPitch,
            "is_loaded": loaded,
            "is_buffering": waiting,
            "is_live": duration.isInfinite,
            "current_offset_from_live": NSNull(),
            "did_just_finish": finished,
            "error": box.error ?? NSNull(),
            "playback_state": box.error != nil ? "error" : (playing ? "playing" : "ready"),
            "time_control_status": playing ? "playing" : (waiting ? "waiting" : "paused"),
            "reason_for_waiting_to_play": waiting ? (box.player.reasonForWaitingToPlay?.rawValue ?? "buffering") : "",
            "media_services_did_reset": false,
        ])
    }

    private func playerSamples(_ payloadJson: String) async -> String {
        guard let box = player(payloadJson) else { return playerMissing(payloadJson) }
        box.sampling = true
        guard let uri = box.source?.uri, let url = URL(string: uri), url.isFileURL else {
            return envelope(data: [] as [Any])
        }
        guard let file = try? AVAudioFile(forReading: url) else { return envelope(data: [] as [Any]) }
        let frames = AVAudioFrameCount(min(256, Int(file.length)))
        guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: frames) else {
            return envelope(data: [] as [Any])
        }
        try? file.read(into: buffer)
        var channels: [[String: Any]] = []
        if let data = buffer.floatChannelData {
            for index in 0..<Int(buffer.format.channelCount) {
                let samples = Array(UnsafeBufferPointer(start: data[index], count: Int(buffer.frameLength))).map { Double($0) }
                channels.append(["frames": samples])
            }
        }
        return envelope(data: [["timestamp": finite(box.player.currentTime().seconds), "channels": channels]])
    }

    private func playlistAdd(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let source = readSource(payload["source"]) else {
            return envelope(error: "invalid_argument", message: "audio source needs a uri")
        }
        box.sources.append(source)
        if box.sources.count == 1 { applyPlaylistItem(box) }
        return envelope(data: NSNull())
    }

    private func playlistInsert(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let source = readSource(payload["source"]) else {
            return envelope(error: "invalid_argument", message: "audio source needs a uri")
        }
        guard let index = jsonInt(payload["index"]), index >= 0, index <= box.sources.count else {
            return envelope(error: "invalid_argument", message: "index is outside the playlist")
        }
        box.sources.insert(source, at: index)
        if index == box.index { applyPlaylistItem(box) }
        return envelope(data: NSNull())
    }

    private func playlistRemove(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let index = jsonInt(payload["index"]), index >= 0, index < box.sources.count else {
            return envelope(error: "invalid_argument", message: "index is outside the playlist")
        }
        box.sources.remove(at: index)
        if box.index >= box.sources.count { box.index = max(0, box.sources.count - 1) }
        applyPlaylistItem(box)
        return envelope(data: NSNull())
    }

    private func playlistClear(_ payloadJson: String) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        box.sources.removeAll()
        box.index = 0
        pausePlaylist(box)
        box.player.replaceCurrentItem(with: nil)
        return envelope(data: NSNull())
    }

    private func playlistMove(_ payloadJson: String, direction: Int) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        guard !box.sources.isEmpty else { return envelope(data: NSNull()) }
        let previous = box.index
        var next = box.index + direction
        if next < 0 || next >= box.sources.count {
            guard box.loop == "all" else { return envelope(data: NSNull()) }
            next = next < 0 ? box.sources.count - 1 : 0
        }
        guard next != previous else { return envelope(data: NSNull()) }
        box.index = next
        box.events.append(["current_index": next, "previous_index": previous])
        box.didJustFinish = false
        applyPlaylistItem(box)
        if box.playing { box.player.playImmediately(atRate: box.rate == 0 ? 1 : box.rate) }
        return envelope(data: NSNull())
    }

    private func playlistSkip(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let index = jsonInt(payload["index"]), index >= 0, index < box.sources.count else {
            return envelope(error: "invalid_argument", message: "index is outside the playlist")
        }
        let previous = box.index
        box.index = index
        if previous != index { box.events.append(["current_index": index, "previous_index": previous]) }
        applyPlaylistItem(box)
        if box.playing { box.player.playImmediately(atRate: box.rate == 0 ? 1 : box.rate) }
        return envelope(data: NSNull())
    }

    private func playlistPlay(_ payloadJson: String) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        guard active else { return envelope(error: "not_allowed", message: "Audio is inactive") }
        guard !box.sources.isEmpty else { return envelope(error: "unavailable", message: "The playlist has no tracks") }
        box.player.playImmediately(atRate: box.rate == 0 ? 1 : box.rate)
        box.playing = true
        box.didJustFinish = false
        return envelope(data: NSNull())
    }

    private func playlistPause(_ payloadJson: String) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        pausePlaylist(box)
        return envelope(data: NSNull())
    }

    private func playlistSeek(_ payloadJson: String) async -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let seconds = jsonDouble(payload["seconds"]), seconds.isFinite, seconds >= 0 else {
            return envelope(error: "invalid_argument", message: "seconds must be a non-negative number")
        }
        await withCheckedContinuation { continuation in
            box.player.seek(to: CMTime(seconds: seconds, preferredTimescale: 1000)) { _ in continuation.resume() }
        }
        return envelope(data: NSNull())
    }

    private func playlistVolume(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let volume = jsonDouble(payload["volume"]), volume.isFinite, volume >= 0, volume <= 1 else {
            return envelope(error: "invalid_argument", message: "volume must be from 0.0 to 1.0")
        }
        box.volume = Float(volume)
        box.player.volume = box.volume
        return envelope(data: NSNull())
    }

    private func playlistMuted(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let muted = jsonBool(payload["muted"]) else {
            return envelope(error: "invalid_argument", message: "muted must be a boolean")
        }
        box.muted = muted
        box.player.isMuted = muted
        return envelope(data: NSNull())
    }

    private func playlistLoop(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let loop = payload["loop"] as? String, ["none", "single", "all"].contains(loop) else {
            return envelope(error: "invalid_argument", message: "loop must be none, single, or all")
        }
        box.loop = loop
        return envelope(data: NSNull())
    }

    private func playlistRate(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = playlists[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "playlist") }
        guard let rate = jsonDouble(payload["rate"]), rate.isFinite, rate >= 0, rate <= 2 else {
            return envelope(error: "invalid_argument", message: "rate must be from 0.0 to 2.0")
        }
        box.rate = Float(rate)
        box.player.rate = box.playing ? box.rate : 0
        return envelope(data: NSNull())
    }

    private func playlistDestroy(_ payloadJson: String) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        pausePlaylist(box)
        box.player.replaceCurrentItem(with: nil)
        if lockOwner?.kind == "playlist", lockOwner?.id == box.id { clearNowPlaying() }
        playlists.removeValue(forKey: box.id)
        return envelope(data: NSNull())
    }

    private func playlistStatus(_ payloadJson: String) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        let finished = box.didJustFinish
        box.didJustFinish = false
        let playing = box.player.timeControlStatus == .playing || (box.playing && box.player.currentItem == nil && !box.sources.isEmpty)
        if box.player.currentItem != nil { box.playing = box.player.timeControlStatus == .playing }
        let duration = box.player.currentItem?.duration.seconds ?? 0
        return envelope(data: [
            "id": box.id,
            "current_index": box.sources.isEmpty ? 0 : box.index,
            "current_time": finite(box.player.currentTime().seconds),
            "duration": finite(duration),
            "playing": playing,
            "loop": box.loop,
            "muted": box.muted,
            "playback_rate": Double(box.rate),
            "volume": Double(box.volume),
            "is_loaded": box.sources.isEmpty || box.player.currentItem?.status == .readyToPlay,
            "is_buffering": box.player.timeControlStatus == .waitingToPlayAtSpecifiedRate,
            "did_just_finish": finished,
            "track_count": box.sources.count,
        ])
    }

    private func playlistEvents(_ payloadJson: String) -> String {
        guard let box = playlist(payloadJson) else { return playlistMissing(payloadJson) }
        let events = box.events
        box.events = []
        return envelope(data: events)
    }

    private func recorderPrepare(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = recorders[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "recorder") }
        var merged = box.options
        for (key, value) in payload where key != "id" { merged[key] = value }
        if let name = merged["file_name"] as? String, badFileName(name) {
            return envelope(error: "invalid_argument", message: "file_name cannot contain a path")
        }
        if let directory = merged["directory"] as? String, directory != "cache", directory != "document" {
            return envelope(error: "invalid_argument", message: "directory must be cache or document")
        }
        switch AVAudioApplication.shared.recordPermission {
        case .denied:
            return envelope(error: "permission_denied", message: "Microphone permission was denied")
        case .undetermined, .granted:
            break
        @unknown default:
            break
        }
        let ext = (merged["extension"] as? String) ?? ".m4a"
        let directory = (merged["directory"] as? String) ?? "cache"
        guard let url = recordingURL(fileName: merged["file_name"] as? String, ext: ext, directory: directory) else {
            return envelope(error: "unavailable", message: "The recording file could not be created")
        }
        applySession()
        let settings = recorderSettings(merged)
        guard let recorder = try? AVAudioRecorder(url: url, settings: settings) else {
            return envelope(error: "unavailable", message: "The recorder could not be prepared")
        }
        recorder.isMeteringEnabled = jsonBool(merged["is_metering_enabled"]) ?? false
        guard recorder.prepareToRecord() else {
            return envelope(error: "unavailable", message: "The recorder could not be prepared")
        }
        box.options = merged
        box.recorder = recorder
        box.url = url
        box.prepared = true
        box.recording = false
        return envelope(data: NSNull())
    }

    private func recorderRecord(_ payloadJson: String, atKey: String?, durationKey: String?) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = recorders[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "recorder") }
        guard box.prepared, let recorder = box.recorder else {
            return envelope(error: "not_prepared", message: "The recorder has not been prepared")
        }
        if recorder.isRecording { return envelope(error: "already_recording", message: "The recorder is already recording") }
        let atTime = atKey.flatMap { jsonDouble(payload[$0]) }
        let forDuration = durationKey.flatMap { jsonDouble(payload[$0]) }
        if atKey != nil, payload[atKey!] != nil, atTime == nil || (atTime ?? -1) < 0 {
            return envelope(error: "invalid_argument", message: "at_time must be a non-negative number")
        }
        if durationKey != nil, payload[durationKey!] != nil, forDuration == nil || (forDuration ?? 0) <= 0 {
            return envelope(error: "invalid_argument", message: "for_duration must be a positive number")
        }
        let started: Bool
        if let atTime, let forDuration {
            started = recorder.record(atTime: recorder.deviceCurrentTime + atTime, forDuration: forDuration)
        } else if let atTime {
            started = recorder.record(atTime: recorder.deviceCurrentTime + atTime)
        } else if let forDuration {
            started = recorder.record(forDuration: forDuration)
        } else {
            started = recorder.record()
        }
        guard started else { return envelope(error: "permission_denied", message: "Microphone permission was denied") }
        box.recording = true
        return envelope(data: NSNull())
    }

    private func recorderPause(_ payloadJson: String) -> String {
        guard let box = recorder(payloadJson) else { return recorderMissing(payloadJson) }
        guard let recorder = box.recorder, recorder.isRecording else {
            return envelope(error: "not_allowed", message: "The recorder is not recording")
        }
        recorder.pause()
        box.recording = false
        return envelope(data: NSNull())
    }

    private func recorderStop(_ payloadJson: String) -> String {
        guard let box = recorder(payloadJson) else { return recorderMissing(payloadJson) }
        guard box.prepared, let recorder = box.recorder else {
            return envelope(error: "not_prepared", message: "The recorder has not been prepared")
        }
        guard recorder.isRecording || box.recording else {
            return envelope(error: "not_allowed", message: "The recorder is not recording")
        }
        recorder.stop()
        box.recording = false
        return envelope(data: NSNull())
    }

    private func recorderStatus(_ payloadJson: String) -> String {
        guard let box = recorder(payloadJson) else { return recorderMissing(payloadJson) }
        let recorder = box.recorder
        if recorder?.isMeteringEnabled == true { recorder?.updateMeters() }
        let metering: Any = recorder?.isMeteringEnabled == true ? recorder?.averagePower(forChannel: 0) ?? 0 : NSNull()
        var size = 0
        if let path = box.url?.path, let value = try? FileManager.default.attributesOfItem(atPath: path)[.size] as? NSNumber {
            size = value.intValue
        }
        return envelope(data: [
            "can_record": box.prepared && recorder?.isRecording != true,
            "duration_millis": (recorder?.currentTime ?? 0) * 1000,
            "file_size": size,
            "is_recording": recorder?.isRecording == true,
            "media_services_did_reset": false,
            "metering": metering,
            "url": box.url?.absoluteString ?? NSNull(),
        ])
    }

    private func recorderInputs(_ payloadJson: String) -> String {
        guard let box = recorder(payloadJson) else { return recorderMissing(payloadJson) }
        guard box.prepared else { return envelope(error: "not_prepared", message: "The recorder has not been prepared") }
        return envelope(data: sessionInputs())
    }

    private func recorderCurrentInput(_ payloadJson: String) -> String {
        guard let box = recorder(payloadJson) else { return recorderMissing(payloadJson) }
        guard box.prepared else { return envelope(error: "not_prepared", message: "The recorder has not been prepared") }
        let inputs = sessionInputs()
        if let uid = box.inputUid, let match = inputs.first(where: { ($0["uid"] as? String) == uid }) {
            return envelope(data: match)
        }
        if let current = AVAudioSession.sharedInstance().currentRoute.inputs.first {
            return envelope(data: inputObject(current))
        }
        return envelope(data: inputs.first ?? ["name": "Microphone", "type": "microphone", "uid": "default"])
    }

    private func recorderSetInput(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = recorders[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "recorder") }
        guard box.prepared else { return envelope(error: "not_prepared", message: "The recorder has not been prepared") }
        guard let uid = payload["input_uid"] as? String, !uid.isEmpty else {
            return envelope(error: "invalid_argument", message: "input_uid must be a string")
        }
        let session = AVAudioSession.sharedInstance()
        guard let port = session.availableInputs?.first(where: { $0.uid == uid }) else {
            return envelope(error: "invalid_argument", message: "input_uid is not an available input")
        }
        do {
            try session.setPreferredInput(port)
        } catch {
            return envelope(error: "unavailable", message: "The recording input could not be selected")
        }
        box.inputUid = uid
        return envelope(data: NSNull())
    }

    private func streamStart(_ payloadJson: String) -> String {
        guard let box = stream(payloadJson) else { return streamMissing(payloadJson) }
        if box.streaming { return envelope(data: NSNull()) }
        switch AVAudioApplication.shared.recordPermission {
        case .denied:
            return envelope(error: "permission_denied", message: "Microphone permission was denied")
        case .undetermined:
            return envelope(error: "permission_denied", message: "Microphone permission was denied")
        case .granted:
            break
        @unknown default:
            return envelope(error: "permission_denied", message: "Microphone permission was denied")
        }
        applySession()
        let engine = AVAudioEngine()
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        let streamId = box.id
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
            guard let copied = copyInterleaved(buffer) else { return }
            Task { @MainActor in
                AudioHost.shared.appendSamples(streamId, samples: copied.samples, channels: copied.channels)
            }
        }
        do {
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            return envelope(error: "unavailable", message: "The microphone stream could not start")
        }
        box.engine = engine
        box.streaming = true
        box.deliveredChannels = Int(format.channelCount)
        box.deliveredRate = Int(format.sampleRate)
        box.startedAt = Date()
        return envelope(data: NSNull())
    }

    fileprivate func appendSamples(_ id: String, samples interleaved: [Float], channels: Int) {
        guard let box = streams[id], channels > 0, !interleaved.isEmpty else { return }
        let bytes: Data
        if box.encoding == "int16" {
            var raw = Data(count: interleaved.count * 2)
            raw.withUnsafeMutableBytes { pointer in
                let dest = pointer.bindMemory(to: Int16.self)
                for (index, sample) in interleaved.enumerated() {
                    let clamped = max(-1, min(1, sample))
                    dest[index] = Int16(clamped < 0 ? clamped * 32768 : clamped * 32767)
                }
            }
            bytes = raw
        } else {
            bytes = interleaved.withUnsafeBufferPointer { Data(buffer: $0) }
        }
        let timestamp = box.startedAt.map { Date().timeIntervalSince($0) } ?? 0
        box.buffers.append([
            "channels": channels,
            "data": bytes.base64EncodedString(),
            "sample_rate": box.deliveredRate,
            "timestamp": timestamp,
        ])
        if box.buffers.count > 32 { box.buffers.removeFirst(box.buffers.count - 32) }
        if box.file != nil { box.fileBytes.append(bytes) }
    }

    private func streamStop(_ payloadJson: String) -> String {
        guard let box = stream(payloadJson) else { return streamMissing(payloadJson) }
        if box.file != nil { _ = closeStreamFile(box) }
        releaseStream(box)
        return envelope(data: NSNull())
    }

    private func streamStartFile(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard let box = streams[payload["id"] as? String ?? ""] else { return missing(payload["id"], kind: "stream") }
        guard box.streaming else { return envelope(error: "not_allowed", message: "The stream is not capturing") }
        guard box.file == nil else { return envelope(error: "not_allowed", message: "A file recording is already in progress") }
        let format = payload["format"] as? String ?? "wav"
        guard format == "wav" || format == "pcm" else {
            return envelope(error: "invalid_argument", message: "format must be wav or pcm")
        }
        let directory = payload["directory"] as? String ?? "cache"
        guard directory == "cache" || directory == "document" else {
            return envelope(error: "invalid_argument", message: "directory must be cache or document")
        }
        let uri: String
        if let given = payload["uri"] as? String, !given.isEmpty {
            uri = given
        } else if let url = recordingURL(fileName: UUID().uuidString, ext: format == "wav" ? ".wav" : ".pcm", directory: directory) {
            uri = url.absoluteString
        } else {
            return envelope(error: "unavailable", message: "The recording file could not be created")
        }
        box.file = uri
        box.fileFormat = format
        box.fileBytes = Data()
        return envelope(data: ["uri": uri])
    }

    private func streamStopFile(_ payloadJson: String) -> String {
        guard let box = stream(payloadJson) else { return streamMissing(payloadJson) }
        guard box.file != nil else { return envelope(error: "not_allowed", message: "No file recording is in progress") }
        return envelope(data: closeStreamFile(box))
    }

    private func streamStatus(_ payloadJson: String) -> String {
        guard let box = stream(payloadJson) else { return streamMissing(payloadJson) }
        return envelope(data: [
            "is_streaming": box.streaming,
            "channels": box.streaming ? box.deliveredChannels : 0,
            "sample_rate": box.streaming ? box.deliveredRate : 0,
        ])
    }

    private func streamBuffers(_ payloadJson: String) -> String {
        guard let box = stream(payloadJson) else { return streamMissing(payloadJson) }
        let buffers = box.buffers
        box.buffers = []
        return envelope(data: buffers)
    }

    private func setLock(_ payloadJson: String, kind: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard owns(kind, payload["id"]) else { return missing(payload["id"], kind: kind) }
        guard let active = jsonBool(payload["active"]) else {
            return envelope(error: "invalid_argument", message: "active must be a boolean")
        }
        if active && mode.interruption != "do_not_mix" && mode.interruption != "do_not_mix_persistent" {
            return envelope(error: "not_allowed", message: "Lock screen controls need interruption_mode do_not_mix or do_not_mix_persistent")
        }
        let id = payload["id"] as? String ?? ""
        if !active {
            if lockOwner?.kind == kind, lockOwner?.id == id { clearNowPlaying() }
            return envelope(data: NSNull())
        }
        lockOwner = LockOwner(
            kind: kind,
            id: id,
            metadata: payload["metadata"] as? [String: Any] ?? [:],
            options: payload["options"] as? [String: Any] ?? [:]
        )
        publishNowPlaying()
        return envelope(data: NSNull())
    }

    private func updateLock(_ payloadJson: String, kind: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard owns(kind, payload["id"]) else { return missing(payload["id"], kind: kind) }
        guard let metadata = payload["metadata"] as? [String: Any] else {
            return envelope(error: "invalid_argument", message: "metadata must be an object")
        }
        guard lockOwner?.kind == kind, lockOwner?.id == payload["id"] as? String else { return envelope(data: NSNull()) }
        lockOwner?.metadata = metadata
        publishNowPlaying()
        return envelope(data: NSNull())
    }

    private func clearLock(_ payloadJson: String, kind: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        guard owns(kind, payload["id"]) else { return missing(payload["id"], kind: kind) }
        if lockOwner?.kind == kind, lockOwner?.id == payload["id"] as? String { clearNowPlaying() }
        return envelope(data: NSNull())
    }

    private func publishNowPlaying() {
        guard let owner = lockOwner else { return }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: owner.metadata["title"] as? String ?? "",
            MPMediaItemPropertyArtist: owner.metadata["artist"] as? String ?? "",
            MPMediaItemPropertyAlbumTitle: owner.metadata["album_title"] as? String ?? "",
        ]
        if jsonBool(owner.options["is_live_stream"]) == true {
            info[MPNowPlayingInfoPropertyIsLiveStream] = true
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        let commands = MPRemoteCommandCenter.shared()
        commands.playCommand.isEnabled = true
        commands.pauseCommand.isEnabled = true
        commands.nextTrackCommand.isEnabled = jsonBool(owner.options["show_next_track"]) ?? true
        commands.previousTrackCommand.isEnabled = jsonBool(owner.options["show_previous_track"]) ?? true
        commands.skipForwardCommand.isEnabled = jsonBool(owner.options["show_seek_forward"]) ?? true
        commands.skipBackwardCommand.isEnabled = jsonBool(owner.options["show_seek_backward"]) ?? true
    }

    private func clearNowPlaying() {
        lockOwner = nil
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }

    private func load(_ source: Source, into box: PlayerBox) async {
        box.source = source
        preloaded.removeValue(forKey: source.uri)
        guard let remote = URL(string: source.uri) else {
            box.error = "audio source needs a uri"
            return
        }
        let url: URL
        if box.downloadFirst {
            do {
                let (file, _) = try await URLSession.shared.download(from: remote)
                let dest = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".audio")
                try? FileManager.default.removeItem(at: dest)
                try FileManager.default.moveItem(at: file, to: dest)
                url = dest
            } catch {
                box.error = "Audio download failed"
                return
            }
        } else {
            url = remote
        }
        let item: AVPlayerItem
        if source.headers.isEmpty {
            item = AVPlayerItem(url: url)
        } else {
            let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": source.headers])
            item = AVPlayerItem(asset: asset)
        }
        if let duration = preloaded[source.uri] {
            item.preferredForwardBufferDuration = duration
        }
        box.player.replaceCurrentItem(with: item)
        observeEnd(of: item, playerId: box.id, playlistId: nil)
    }

    private func applyPlaylistItem(_ box: PlaylistBox) {
        guard box.sources.indices.contains(box.index) else {
            box.player.replaceCurrentItem(with: nil)
            return
        }
        let source = box.sources[box.index]
        preloaded.removeValue(forKey: source.uri)
        guard let url = URL(string: source.uri) else { return }
        let item: AVPlayerItem
        if source.headers.isEmpty {
            item = AVPlayerItem(url: url)
        } else {
            item = AVPlayerItem(asset: AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": source.headers]))
        }
        box.player.replaceCurrentItem(with: item)
        observeEnd(of: item, playerId: nil, playlistId: box.id)
    }

    private func observeEnd(of item: AVPlayerItem, playerId: String?, playlistId: String?) {
        NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { _ in
            Task { @MainActor in
                if let playerId, let box = AudioHost.shared.players[playerId] {
                    if box.loop {
                        box.player.seek(to: .zero)
                        box.player.play()
                    } else {
                        box.playing = false
                        box.didJustFinish = true
                    }
                }
                if let playlistId, let box = AudioHost.shared.playlists[playlistId] {
                    AudioHost.shared.playlistEnded(box)
                }
            }
        }
    }

    fileprivate func playlistEnded(_ box: PlaylistBox) {
        if box.loop == "single" {
            box.player.seek(to: .zero)
            if box.playing { box.player.play() }
            return
        }
        let previous = box.index
        if box.index + 1 < box.sources.count {
            box.index += 1
            box.events.append(["current_index": box.index, "previous_index": previous])
            applyPlaylistItem(box)
            if box.playing { box.player.play() }
            return
        }
        if box.loop == "all", !box.sources.isEmpty {
            box.index = 0
            box.events.append(["current_index": 0, "previous_index": previous])
            applyPlaylistItem(box)
            if box.playing { box.player.play() }
            return
        }
        box.playing = false
        box.didJustFinish = true
    }

    private func pausePlayer(_ box: PlayerBox) {
        box.playing = false
        box.player.pause()
    }

    private func pausePlaylist(_ box: PlaylistBox) {
        box.playing = false
        box.player.pause()
    }

    private func releaseStream(_ box: StreamBox) {
        box.engine?.inputNode.removeTap(onBus: 0)
        box.engine?.stop()
        box.engine = nil
        box.streaming = false
    }

    private func closeStreamFile(_ box: StreamBox) -> [String: Any] {
        let uri = box.file ?? ""
        let format = box.fileFormat
        let pcm = box.fileBytes
        box.file = nil
        box.fileBytes = Data()
        let channels = max(box.deliveredChannels, 1)
        let sampleRate = max(box.deliveredRate, 1)
        let bytesPerSample = box.encoding == "int16" ? 2 : 4
        var body = pcm
        if format == "wav" {
            body = wavHeader(dataSize: pcm.count, channels: channels, sampleRate: sampleRate, encoding: box.encoding) + pcm
        }
        if let url = URL(string: uri), url.isFileURL {
            try? body.write(to: url)
        }
        let duration = Double(pcm.count) / Double(bytesPerSample * channels * sampleRate)
        return [
            "uri": uri,
            "channels": channels,
            "duration": duration,
            "encoding": box.encoding,
            "sample_rate": sampleRate,
            "size": body.count,
        ]
    }

    private func recorderSettings(_ options: [String: Any]) -> [String: Any] {
        let ios = options["ios"] as? [String: Any] ?? [:]
        let sampleRate = jsonDouble(options["sample_rate"]) ?? jsonDouble(ios["sample_rate"]) ?? 44100
        let channels = jsonInt(options["number_of_channels"]) ?? 2
        let bitRate = jsonInt(options["bit_rate"]) ?? 128000
        var settings: [String: Any] = [
            AVFormatIDKey: formatId(ios["output_format"]),
            AVSampleRateKey: sampleRate,
            AVNumberOfChannelsKey: channels,
            AVEncoderBitRateKey: bitRate,
            AVEncoderAudioQualityKey: qualityValue(ios["audio_quality"]),
        ]
        if let depth = jsonInt(ios["linear_pcm_bit_depth"]) { settings[AVLinearPCMBitDepthKey] = depth }
        if let endian = jsonBool(ios["linear_pcm_is_big_endian"]) { settings[AVLinearPCMIsBigEndianKey] = endian }
        if let float = jsonBool(ios["linear_pcm_is_float"]) { settings[AVLinearPCMIsFloatKey] = float }
        return settings
    }

    private func formatId(_ value: Any?) -> UInt32 {
        if let number = value as? NSNumber, jsonBool(value) == nil { return number.uint32Value }
        if let text = value as? String {
            var code: UInt32 = 0
            let bytes = Array(text.utf8.prefix(4))
            for index in 0..<4 {
                let byte: UInt32 = index < bytes.count ? UInt32(bytes[index]) : 0x20
                code = (code << 8) | byte
            }
            return code
        }
        return 0x61616320
    }

    private func qualityValue(_ value: Any?) -> Int {
        if let number = value as? NSNumber, jsonBool(value) == nil { return number.intValue }
        switch value as? String {
        case "min": return 0
        case "low": return 32
        case "medium": return 64
        case "high": return 96
        case "max": return 127
        default: return 127
        }
    }

    private func recordingURL(fileName: String?, ext: String, directory: String) -> URL? {
        let root = directory == "document"
            ? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
            : FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        guard let root else { return nil }
        let folder = root.appendingPathComponent("ExpoAudio", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let suffix = ext.hasPrefix(".") ? ext : ".\(ext)"
        return folder.appendingPathComponent((fileName ?? UUID().uuidString) + suffix)
    }

    private func sessionInputs() -> [[String: Any]] {
        let ports = AVAudioSession.sharedInstance().availableInputs ?? []
        if ports.isEmpty { return [["name": "Microphone", "type": "microphone", "uid": "default"]] }
        return ports.map(inputObject)
    }

    private func inputObject(_ port: AVAudioSessionPortDescription) -> [String: Any] {
        ["name": port.portName, "type": port.portType.rawValue, "uid": port.uid]
    }

    private func owns(_ kind: String, _ id: Any?) -> Bool {
        let key = id as? String ?? ""
        if kind == "player" { return players[key] != nil }
        return playlists[key] != nil
    }

    private func player(_ payloadJson: String) -> PlayerBox? {
        guard let payload = object(payloadJson), let id = payload["id"] as? String else { return nil }
        return players[id]
    }

    private func playlist(_ payloadJson: String) -> PlaylistBox? {
        guard let payload = object(payloadJson), let id = payload["id"] as? String else { return nil }
        return playlists[id]
    }

    private func recorder(_ payloadJson: String) -> RecorderBox? {
        guard let payload = object(payloadJson), let id = payload["id"] as? String else { return nil }
        return recorders[id]
    }

    private func stream(_ payloadJson: String) -> StreamBox? {
        guard let payload = object(payloadJson), let id = payload["id"] as? String else { return nil }
        return streams[id]
    }

    private func playerMissing(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        return missing(payload["id"], kind: "player")
    }

    private func playlistMissing(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        return missing(payload["id"], kind: "playlist")
    }

    private func recorderMissing(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        return missing(payload["id"], kind: "recorder")
    }

    private func streamMissing(_ payloadJson: String) -> String {
        guard let payload = object(payloadJson) else { return badPayload() }
        return missing(payload["id"], kind: "stream")
    }

    private func missing(_ id: Any?, kind: String) -> String {
        guard let id = id as? String, !id.isEmpty else {
            return envelope(error: "invalid_argument", message: "id must be a string")
        }
        return envelope(error: "not_found", message: "Unknown \(kind) '\(id)'")
    }
}

private struct Mode {
    var allowsBackgroundRecording = false
    var allowsRecording = false
    var interruption = "mix_with_others"
    var playsInSilentMode = true
    var shouldPlayInBackground = false
    var earpiece = false
}

private struct Source {
    var uri: String
    var headers: [String: String]
    var name: String?
}

private struct LockOwner {
    var kind: String
    var id: String
    var metadata: [String: Any]
    var options: [String: Any]
}

private final class PlayerBox {
    let id: String
    let player = AVPlayer()
    var source: Source?
    var volume: Float = 1
    var muted = false
    var loop = false
    var rate: Float = 1
    var shouldCorrectPitch = true
    var playing = false
    var didJustFinish = false
    var error: String?
    var sampling = false
    var allowsExternalPlayback = true
    var downloadFirst = false
    init(id: String) { self.id = id }
}

private final class PlaylistBox {
    let id: String
    let player = AVPlayer()
    var sources: [Source] = []
    var index = 0
    var loop = "none"
    var volume: Float = 1
    var muted = false
    var rate: Float = 1
    var playing = false
    var didJustFinish = false
    var events: [[String: Any]] = []
    init(id: String) { self.id = id }
}

private final class RecorderBox {
    let id: String
    var options: [String: Any] = [:]
    var prepared = false
    var recording = false
    var recorder: AVAudioRecorder?
    var url: URL?
    var inputUid: String?
    init(id: String) { self.id = id }
}

private final class StreamBox {
    let id: String
    var channels = 1
    var sampleRate = 48000
    var encoding = "float32"
    var streaming = false
    var engine: AVAudioEngine?
    var buffers: [[String: Any]] = []
    var deliveredChannels = 0
    var deliveredRate = 0
    var startedAt: Date?
    var file: String?
    var fileFormat = "wav"
    var fileBytes = Data()
    init(id: String) { self.id = id }
}

private func copyInterleaved(_ buffer: AVAudioPCMBuffer) -> (samples: [Float], channels: Int)? {
    guard let data = buffer.floatChannelData else { return nil }
    let frames = Int(buffer.frameLength)
    let channels = Int(buffer.format.channelCount)
    guard frames > 0, channels > 0 else { return nil }
    var samples = [Float]()
    samples.reserveCapacity(frames * channels)
    for frame in 0..<frames {
        for channel in 0..<channels {
            samples.append(data[channel][frame])
        }
    }
    return (samples, channels)
}

private func readSource(_ value: Any?) -> Source? {
    if value is NSNumber { return nil }
    if let uri = value as? String, !uri.isEmpty {
        return Source(uri: uri, headers: [:], name: nil)
    }
    guard let object = value as? [String: Any], let uri = object["uri"] as? String, !uri.isEmpty else { return nil }
    var headers: [String: String] = [:]
    if let raw = object["headers"] as? [String: Any] {
        for (key, item) in raw {
            if let text = item as? String { headers[key] = text }
        }
    }
    return Source(uri: uri, headers: headers, name: object["name"] as? String)
}

private func badFileName(_ name: String) -> Bool {
    name.contains("/") || name.contains("\\") || name.contains("..")
}

private func finite(_ value: Double) -> Double {
    value.isFinite ? value : 0
}

private func wavHeader(dataSize: Int, channels: Int, sampleRate: Int, encoding: String) -> Data {
    let bytesPerSample = encoding == "int16" ? 2 : 4
    var data = Data(count: 44)
    data.replaceSubrange(0..<4, with: Data("RIFF".utf8))
    writeU32(&data, 4, UInt32(36 + dataSize))
    data.replaceSubrange(8..<12, with: Data("WAVE".utf8))
    data.replaceSubrange(12..<16, with: Data("fmt ".utf8))
    writeU32(&data, 16, 16)
    writeU16(&data, 20, encoding == "int16" ? 1 : 3)
    writeU16(&data, 22, UInt16(channels))
    writeU32(&data, 24, UInt32(sampleRate))
    writeU32(&data, 28, UInt32(sampleRate * channels * bytesPerSample))
    writeU16(&data, 32, UInt16(channels * bytesPerSample))
    writeU16(&data, 34, UInt16(bytesPerSample * 8))
    data.replaceSubrange(36..<40, with: Data("data".utf8))
    writeU32(&data, 40, UInt32(dataSize))
    return data
}

private func writeU16(_ data: inout Data, _ offset: Int, _ value: UInt16) {
    data[offset] = UInt8(value & 0xff)
    data[offset + 1] = UInt8((value >> 8) & 0xff)
}

private func writeU32(_ data: inout Data, _ offset: Int, _ value: UInt32) {
    data[offset] = UInt8(value & 0xff)
    data[offset + 1] = UInt8((value >> 8) & 0xff)
    data[offset + 2] = UInt8((value >> 16) & 0xff)
    data[offset + 3] = UInt8((value >> 24) & 0xff)
}

private func object(_ payloadJson: String) -> [String: Any]? {
    let trimmed = payloadJson.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return [:] }
    guard let data = trimmed.data(using: .utf8),
          let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    return value
}

private func jsonBool(_ value: Any?) -> Bool? {
    guard let number = value as? NSNumber else { return nil }
    if CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue }
    return nil
}

private func jsonDouble(_ value: Any?) -> Double? {
    guard let number = value as? NSNumber, jsonBool(value) == nil else { return nil }
    return number.doubleValue
}

private func jsonInt(_ value: Any?) -> Int? {
    guard let number = jsonDouble(value) else { return nil }
    return Int(number)
}

private func badPayload() -> String {
    envelope(error: "invalid_argument", message: "audio payload is not JSON")
}

private func permission(_ status: String, canAsk: Bool) -> String {
    envelope(data: [
        "granted": status == "granted",
        "status": status,
        "can_ask_again": canAsk,
        "expires": "never",
    ])
}

private func envelope(data: Any) -> String {
    let body: [String: Any] = ["ok": true, "data": data]
    guard let encoded = try? JSONSerialization.data(withJSONObject: body),
          let text = String(data: encoded, encoding: .utf8) else {
        return #"{"ok":false,"code":"internal","message":"Could not encode audio result"}"#
    }
    return text
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    guard let encoded = try? JSONSerialization.data(withJSONObject: body),
          let text = String(data: encoded, encoding: .utf8) else {
        return #"{"ok":false,"code":"internal","message":"Could not encode audio error"}"#
    }
    return text
}
