import AVFoundation
import Foundation

/// Player state shared by `VideoPlugin` and `VideoView`.
@MainActor
final class VideoSession: ObservableObject {
    static let shared = VideoSession()
    let player = AVPlayer()
    @Published private(set) var uri: String?
    @Published private(set) var playing = false
    @Published private(set) var currentTime = 0.0
    @Published private(set) var duration = 0.0
    @Published private(set) var volume = 1.0
    @Published private(set) var muted = false
    @Published private(set) var loop = false
    @Published private(set) var playbackRate = 1.0
    @Published private(set) var status = "idle"
    @Published private(set) var error: String?
    private var observation: NSKeyValueObservation?
    private var endObserver: NSObjectProtocol?

    func reset() {
        observation = nil
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        self.endObserver = nil
        player.replaceCurrentItem(with: nil)
        uri = nil
        playing = false
        currentTime = 0
        duration = 0
        volume = 1
        muted = false
        loop = false
        playbackRate = 1
        status = "idle"
        error = nil
        player.volume = 1
        player.isMuted = false
    }

    func handle(method: String, payloadJson: String) -> String {
        switch method {
        case "replace":
            return replace(payloadJson)
        case "play":
            return play()
        case "pause":
            playing = false
            player.pause()
            return envelopeOk()
        case "replay":
            return replay()
        case "seek_by":
            guard let seconds = seconds(payloadJson) else {
                return envelope(error: "invalid_payload", message: "seconds must be a number")
            }
            return seek(to: currentTime + seconds)
        case "set_current_time":
            guard let seconds = seconds(payloadJson) else {
                return envelope(error: "invalid_payload", message: "seconds must be a number")
            }
            return seek(to: seconds)
        case "set_volume":
            guard let value = number(payloadJson, "volume") else {
                return envelope(error: "invalid_payload", message: "volume must be a number")
            }
            volume = min(1, max(0, value))
            player.volume = Float(volume)
            return envelopeOk()
        case "set_muted":
            guard let value = bool(payloadJson, "muted") else {
                return envelope(error: "invalid_payload", message: "set_muted needs muted")
            }
            muted = value
            player.isMuted = value
            return envelopeOk()
        case "set_loop":
            guard let value = bool(payloadJson, "loop") else {
                return envelope(error: "invalid_payload", message: "set_loop needs loop")
            }
            loop = value
            return envelopeOk()
        case "set_playback_rate":
            guard let value = number(payloadJson, "rate") else {
                return envelope(error: "invalid_payload", message: "rate must be a number")
            }
            playbackRate = min(16, max(0, value))
            player.defaultRate = Float(playbackRate == 0 ? 1 : playbackRate)
            if playing { player.rate = Float(playbackRate) }
            return envelopeOk()
        case "get_status":
            return envelope(ok: snapshot())
        default:
            return envelope(error: "method_not_found", message: "Unknown video method '\(method)'")
        }
    }

    private func replace(_ payloadJson: String) -> String {
        guard let object = jsonObject(payloadJson), object.keys.contains("uri") else {
            return envelope(error: "invalid_payload", message: "replace needs a uri")
        }
        if object["uri"] is NSNull || object["uri"] == nil {
            let keptVolume = volume
            let keptMuted = muted
            let keptLoop = loop
            let keptRate = playbackRate
            reset()
            volume = keptVolume
            muted = keptMuted
            loop = keptLoop
            playbackRate = keptRate
            player.volume = Float(keptVolume)
            player.isMuted = keptMuted
            return envelopeOk()
        }
        guard let raw = object["uri"] as? String, let url = videoURL(raw) else {
            return envelope(error: "invalid_payload", message: "replace needs an http, https, or file uri")
        }
        uri = raw
        status = "loading"
        duration = 0
        currentTime = 0
        error = nil
        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        observe(item)
        if playing { player.play() }
        return envelopeOk()
    }

    private func play() -> String {
        guard uri != nil else {
            return envelope(error: "no_source", message: "play needs a video source")
        }
        playing = true
        player.play()
        if playbackRate != 1 { player.rate = Float(playbackRate) }
        return envelopeOk()
    }

    private func replay() -> String {
        guard uri != nil else {
            return envelope(error: "no_source", message: "replay needs a video source")
        }
        currentTime = 0
        playing = true
        player.seek(to: .zero)
        player.play()
        return envelopeOk()
    }

    private func seek(to seconds: Double) -> String {
        currentTime = clampTime(seconds, duration: duration)
        let time = CMTime(seconds: currentTime, preferredTimescale: 600)
        player.seek(to: time)
        return envelopeOk()
    }

    private func observe(_ item: AVPlayerItem) {
        observation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            Task { @MainActor in
                guard let self else { return }
                switch item.status {
                case .readyToPlay:
                    let seconds = item.duration.seconds
                    self.duration = seconds.isFinite ? seconds : 0
                    self.currentTime = clampTime(self.currentTime, duration: self.duration)
                    self.status = "readyToPlay"
                    self.error = nil
                case .failed:
                    self.status = "error"
                    self.playing = false
                    self.error = item.error?.localizedDescription ?? "The video could not be played"
                    self.player.pause()
                default:
                    self.status = "loading"
                }
            }
        }
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                if self.loop {
                    self.currentTime = 0
                    self.player.seek(to: .zero)
                    self.player.play()
                } else {
                    self.playing = false
                    self.player.pause()
                }
            }
        }
    }

    private func snapshot() -> [String: Any] {
        var body: [String: Any] = [
            "status": status,
            "playing": playing,
            "current_time": currentTime,
            "duration": duration,
            "volume": volume,
            "muted": muted,
            "loop": loop,
            "playback_rate": playbackRate,
        ]
        if let uri { body["uri"] = uri }
        if let error { body["error"] = error }
        return body
    }
}

func videoURL(_ uri: String) -> URL? {
    guard let url = URL(string: uri), let scheme = url.scheme?.lowercased() else { return nil }
    switch scheme {
    case "http", "https", "file":
        return url
    default:
        return nil
    }
}

func clampTime(_ seconds: Double, duration: Double) -> Double {
    let start = max(0, seconds)
    if duration > 0 { return min(duration, start) }
    return start
}

private func seconds(_ payloadJson: String) -> Double? {
    number(payloadJson, "seconds")
}

private func number(_ payloadJson: String, _ key: String) -> Double? {
    guard let object = jsonObject(payloadJson), let value = object[key] as? NSNumber else { return nil }
    return value.doubleValue
}

private func bool(_ payloadJson: String, _ key: String) -> Bool? {
    guard let object = jsonObject(payloadJson) else { return nil }
    return object[key] as? Bool
}

private func jsonObject(_ payloadJson: String) -> [String: Any]? {
    guard let data = payloadJson.data(using: .utf8) else { return nil }
    return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode video"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode video error"}"#
}
