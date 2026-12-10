import Foundation
import UIKit

/// Host plugin for `geeknative_brightness`. One `invoke` entry, same JSON envelope as a native module.
public enum BrightnessPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "request_permission", "get_permission":
                return envelope(ok: "granted")
            case "is_available":
                return envelope(ok: true)
            case "get_brightness":
                return envelope(ok: BrightnessHost.level())
            case "set_brightness":
                return BrightnessHost.setLevel(payloadJson)
            case "get_system_brightness", "get_system_brightness_mode", "is_using_system_brightness":
                return envelope(error: "brightness_unavailable", message: "System brightness is Android only")
            case "set_system_brightness":
                return BrightnessHost.rejectUnlessLevel(payloadJson, unavailable: "System brightness is Android only")
            case "set_system_brightness_mode":
                return BrightnessHost.rejectUnlessMode(payloadJson, unavailable: "System brightness is Android only")
            case "restore_system_brightness":
                return envelope(error: "brightness_unavailable", message: "System brightness is Android only")
            default:
                return envelope(error: "method_not_found", message: "Unknown brightness method '\(method)'")
            }
        }
    }
}

@MainActor
private enum BrightnessHost {
    static func level() -> Double {
        Double(screen().brightness)
    }

    static func setLevel(_ payloadJson: String) -> String {
        guard let value = numberField(payloadJson, "brightness") else {
            return envelope(error: "invalid_argument", message: "brightness must be a number between 0 and 1")
        }
        guard (0...1).contains(value) else {
            return envelope(error: "invalid_argument", message: "brightness must be a number between 0 and 1")
        }
        screen().brightness = CGFloat(value)
        return envelopeOk()
    }

    static func rejectUnlessLevel(_ payloadJson: String, unavailable: String) -> String {
        guard let value = numberField(payloadJson, "brightness"), (0...1).contains(value) else {
            return envelope(error: "invalid_argument", message: "brightness must be a number between 0 and 1")
        }
        return envelope(error: "brightness_unavailable", message: unavailable)
    }

    static func rejectUnlessMode(_ payloadJson: String, unavailable: String) -> String {
        let mode = stringField(payloadJson, "mode")
        guard mode == "automatic" || mode == "manual" else {
            return envelope(error: "invalid_argument", message: "brightness mode must be automatic or manual")
        }
        return envelope(error: "brightness_unavailable", message: unavailable)
    }

    private static func screen() -> UIScreen {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let active = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        return active?.screen ?? .main
    }
}

private func numberField(_ payloadJson: String, _ key: String) -> Double? {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    if let value = object[key] as? Double { return value }
    if let value = object[key] as? Int { return Double(value) }
    return nil
}

private func stringField(_ payloadJson: String, _ key: String) -> String? {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let value = object[key] as? String
    else { return nil }
    return value
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode brightness"}"#
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode brightness error"}"#
}
