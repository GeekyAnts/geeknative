import Foundation
import UIKit

/// Host plugin for `geeknative_hinge`. One `invoke` entry, same JSON envelope as a native module.
public enum HingePlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "is_available":
                return envelope(ok: HingeHost.available)
            case "get_hinge":
                return envelope(ok: HingeHost.hinge())
            default:
                return envelope(error: "method_not_found", message: "Unknown hinge method '\(method)'")
            }
        }
    }
}

@MainActor
private enum HingeHost {
    static var available: Bool {
        #if canImport(UIKit, _version: 9127.0.85)
        if #available(iOS 27.1, *) { return true }
        #endif
        return false
    }

    static func hinge() -> [String: Any]? {
        #if canImport(UIKit, _version: 9127.0.85)
        if #available(iOS 27.1, *) {
            HingeSession.shared.attach()
            return HingeSession.shared.reading
        }
        #endif
        return nil
    }
}

#if canImport(UIKit, _version: 9127.0.85)
@available(iOS 27.1, *)
@MainActor
private final class HingeSession {
    static let shared = HingeSession()
    private var interaction: UIHingeInteraction?
    private var current: (angle: Double, status: String)?

    var reading: [String: Any]? {
        guard let current else { return nil }
        return ["angle": current.angle, "status": current.status]
    }

    func attach() {
        guard let window = keyWindow() else { return }
        if let interaction, interaction.view === window { return }
        if let interaction { interaction.view?.removeInteraction(interaction) }
        let interaction = UIHingeInteraction { [weak self] _, update in
            MainActor.assumeIsolated {
                self?.current = update.hinge.map(reading(from:))
            }
        }
        window.addInteraction(interaction)
        self.interaction = interaction
    }

    private func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        return scene?.keyWindow ?? scene?.windows.first
    }
}

@available(iOS 27.1, *)
private func reading(from hinge: UIHinge) -> (angle: Double, status: String) {
    let status: String
    switch hinge.status {
    case .closed: status = "closed"
    case .partiallyOpen: status = "partially_open"
    case .fullyOpen: status = "fully_open"
    default: status = "unknown"
    }
    return (Double(hinge.angle) * 180 / .pi, status)
}
#endif

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode hinge"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode hinge error"}"#
}
