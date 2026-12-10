import Foundation
import UIKit

/// Host plugin for `geeknative_haptic`. One `invoke` entry, same JSON envelope as a native module.
public enum HapticPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "impact":
                guard let style = stringField(payloadJson, "style"), let feedback = impactStyle(style) else {
                    return envelope(error: "invalid_payload", message: "impact style must be light, medium, or heavy")
                }
                let generator = UIImpactFeedbackGenerator(style: feedback)
                generator.prepare()
                generator.impactOccurred()
                return envelopeOk()
            case "notification":
                guard let kind = stringField(payloadJson, "kind"), let feedback = notificationKind(kind) else {
                    return envelope(error: "invalid_payload", message: "notification kind must be success, warning, or error")
                }
                let generator = UINotificationFeedbackGenerator()
                generator.prepare()
                generator.notificationOccurred(feedback)
                return envelopeOk()
            case "selection":
                let generator = UISelectionFeedbackGenerator()
                generator.prepare()
                generator.selectionChanged()
                return envelopeOk()
            default:
                return envelope(error: "method_not_found", message: "Unknown haptic method '\(method)'")
            }
        }
    }
}

private func impactStyle(_ style: String) -> UIImpactFeedbackGenerator.FeedbackStyle? {
    switch style {
    case "light": return .light
    case "medium": return .medium
    case "heavy": return .heavy
    default: return nil
    }
}

private func notificationKind(_ kind: String) -> UINotificationFeedbackGenerator.FeedbackType? {
    switch kind {
    case "success": return .success
    case "warning": return .warning
    case "error": return .error
    default: return nil
    }
}

private func stringField(_ payloadJson: String, _ key: String) -> String? {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let value = object[key] as? String
    else { return nil }
    return value
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode haptic error"}"#
}
