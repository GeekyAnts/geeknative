import Foundation

/// Host plugin for `geeknative_devtools`. One `invoke` entry, same JSON envelope as the other packages.
public enum DevToolsPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        if !payloadJson.isEmpty, payloadJson.data(using: .utf8).flatMap({ try? JSONSerialization.jsonObject(with: $0) }) == nil {
            return envelope(error: "invalid_payload", message: "DevTools payload is not JSON")
        }
        switch method {
        case "snapshot":
            return envelope(ok: ComponentTracker.shared.snapshotObject())
        case "reset":
            ComponentTracker.shared.reset()
            return envelope(ok: NSNull())
        case "pause":
            ComponentTracker.shared.pause()
            return envelope(ok: NSNull())
        case "resume":
            ComponentTracker.shared.resume()
            return envelope(ok: NSNull())
        default:
            return envelope(error: "method_not_found", message: "Unknown devtools method '\(method)'")
        }
    }
}

private func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode devtools"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode devtools error"}"#
}
