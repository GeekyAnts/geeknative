import AVFoundation
import Foundation

/// Host plugin for `geeknative_speech`. One `invoke` entry, same JSON envelope as a native module.
public enum SpeechPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "speak":
                return SpeechHost.shared.speak(payloadJson)
            case "stop":
                SpeechHost.shared.synthesizer.stopSpeaking(at: .immediate)
                return envelopeOk()
            case "pause":
                SpeechHost.shared.synthesizer.pauseSpeaking(at: .immediate)
                return envelopeOk()
            case "resume":
                SpeechHost.shared.synthesizer.continueSpeaking()
                return envelopeOk()
            case "is_speaking":
                return envelope(ok: SpeechHost.shared.synthesizer.isSpeaking)
            case "get_voices":
                return envelope(ok: SpeechHost.shared.voices())
            default:
                return envelope(error: "method_not_found", message: "Unknown speech method '\(method)'")
            }
        }
    }
}

@MainActor
final class SpeechHost {
    static let shared = SpeechHost()
    let synthesizer = AVSpeechSynthesizer()

    func speak(_ payloadJson: String) -> String {
        guard let object = jsonObject(payloadJson) else {
            return envelope(error: "invalid_payload", message: "Speech payload is not JSON")
        }
        guard let text = object["text"] as? String else {
            return envelope(error: "invalid_payload", message: "speak needs text")
        }
        let utterance = AVSpeechUtterance(string: text)
        if let language = object["language"] as? String {
            utterance.voice = AVSpeechSynthesisVoice(language: language)
        }
        if let identifier = object["voice"] as? String {
            guard let voice = AVSpeechSynthesisVoice(identifier: identifier) else {
                return envelope(error: "invalid_voice", message: "No voice with identifier '\(identifier)'")
            }
            utterance.voice = voice
        }
        if let pitch = number(object["pitch"]) {
            utterance.pitchMultiplier = Float(min(2, max(0.5, pitch)))
        }
        if let rate = number(object["rate"]) {
            utterance.rate = Float(rate) * AVSpeechUtteranceDefaultSpeechRate
        }
        if let volume = number(object["volume"]) {
            utterance.volume = Float(min(1, max(0, volume)))
        }
        if let useSession = object["use_application_audio_session"] as? Bool {
            synthesizer.usesApplicationAudioSession = useSession
        }
        synthesizer.speak(utterance)
        return envelopeOk()
    }

    func voices() -> [[String: String]] {
        AVSpeechSynthesisVoice.speechVoices().map { voice in
            [
                "identifier": voice.identifier,
                "name": voice.name,
                "quality": voice.quality == .enhanced ? "Enhanced" : "Default",
                "language": voice.language,
            ]
        }
    }
}

func jsonObject(_ payloadJson: String) -> [String: Any]? {
    guard let data = payloadJson.data(using: .utf8) else { return nil }
    return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
}

func number(_ value: Any?) -> Double? {
    (value as? NSNumber)?.doubleValue
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode speech"}"#
}

func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode speech error"}"#
}
