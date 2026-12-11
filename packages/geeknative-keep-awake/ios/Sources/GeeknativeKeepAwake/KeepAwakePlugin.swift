import Foundation
import UIKit

/// Host plugin for `geeknative_keep_awake`. One `invoke` entry, same JSON envelope as a native module.
public enum KeepAwakePlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "is_available":
                return envelope(ok: true)
            case "activate":
                return KeepAwakeHost.activate(payloadJson)
            case "deactivate":
                return KeepAwakeHost.deactivate(payloadJson)
            default:
                return envelope(error: "method_not_found", message: "Unknown keep awake method '\(method)'")
            }
        }
    }
}

@MainActor
private enum KeepAwakeHost {
    private static var tags = Set<String>()

    static func activate(_ payloadJson: String) -> String {
        guard let tag = tagOf(payloadJson) else {
            return envelope(error: "invalid_argument", message: "keep awake tag must not be empty")
        }
        tags.insert(tag)
        UIApplication.shared.isIdleTimerDisabled = true
        return envelopeOk()
    }

    static func deactivate(_ payloadJson: String) -> String {
        guard let tag = tagOf(payloadJson) else {
            return envelope(error: "invalid_argument", message: "keep awake tag must not be empty")
        }
        guard tags.remove(tag) != nil else {
            return envelope(error: "tag_not_active", message: "There is no active keep awake with tag '\(tag)'")
        }
        UIApplication.shared.isIdleTimerDisabled = !tags.isEmpty
        return envelopeOk()
    }

    private static func tagOf(_ payloadJson: String) -> String? {
        guard let data = payloadJson.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return nil }
        guard let value = object["tag"] else { return "geeknative-keep-awake" }
        guard let tag = value as? String, !tag.isEmpty else { return nil }
        return tag
    }
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode keep awake"}"#
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode keep awake error"}"#
}
