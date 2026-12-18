import Foundation
import UIKit

/// Host plugin for `geeknative_screen_orientation`. One `invoke` entry, same JSON envelope as a native module.
public enum ScreenOrientationPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "get_orientation":
                return envelope(ok: ScreenOrientationHost.orientation())
            case "get_orientation_lock":
                return envelope(ok: ScreenOrientationHost.lockName())
            case "lock":
                return ScreenOrientationHost.lock(payloadJson)
            case "unlock":
                return ScreenOrientationHost.unlock()
            case "supports_orientation_lock":
                return ScreenOrientationHost.supports(payloadJson)
            default:
                return envelope(error: "method_not_found", message: "Unknown screen orientation method '\(method)'")
            }
        }
    }
}

@MainActor
enum ScreenOrientationHost {
    private static var mask: UIInterfaceOrientationMask = .allButUpsideDown

    static func orientation() -> String {
        switch foregroundScene()?.interfaceOrientation ?? .unknown {
        case .portrait: return "portrait_up"
        case .portraitUpsideDown: return "portrait_down"
        case .landscapeLeft: return "landscape_left"
        case .landscapeRight: return "landscape_right"
        default: return "unknown"
        }
    }

    static func lockName() -> String {
        name(for: mask)
    }

    static func lock(_ payloadJson: String) -> String {
        guard let policy = stringField(payloadJson, "lock"), let next = mask(for: policy) else {
            return envelope(error: "invalid_argument", message: "orientation lock must be a known policy")
        }
        guard supported(next) else {
            return envelope(error: "unsupported_orientation", message: "This device does not support that orientation lock")
        }
        apply(next)
        return envelopeOk()
    }

    static func unlock() -> String {
        apply(.allButUpsideDown)
        return envelopeOk()
    }

    static func supports(_ payloadJson: String) -> String {
        guard let policy = stringField(payloadJson, "lock") else {
            return envelope(error: "invalid_argument", message: "orientation lock must be a known policy")
        }
        if policy == "other" || policy == "unknown" { return envelope(ok: false) }
        guard let next = mask(for: policy) else {
            return envelope(error: "invalid_argument", message: "orientation lock must be a known policy")
        }
        return envelope(ok: supported(next))
    }

    private static func apply(_ next: UIInterfaceOrientationMask) {
        mask = next
        guard let scene = foregroundScene() else { return }
        scene.requestGeometryUpdate(UIWindowScene.GeometryPreferences.iOS(interfaceOrientations: next)) { _ in }
    }

    private static func supported(_ next: UIInterfaceOrientationMask) -> Bool {
        let blocksUpsideDown = (foregroundScene()?.keyWindow?.safeAreaInsets.bottom ?? 0) > 0
        if blocksUpsideDown && next.contains(.portraitUpsideDown) { return false }
        return true
    }

    private static func foregroundScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    }

    private static func mask(for policy: String) -> UIInterfaceOrientationMask? {
        switch policy {
        case "default": return .allButUpsideDown
        case "all": return .all
        case "portrait": return [.portrait, .portraitUpsideDown]
        case "portrait_up": return .portrait
        case "portrait_down": return .portraitUpsideDown
        case "landscape": return .landscape
        case "landscape_left": return .landscapeLeft
        case "landscape_right": return .landscapeRight
        default: return nil
        }
    }

    private static func name(for mask: UIInterfaceOrientationMask) -> String {
        switch mask {
        case .allButUpsideDown: return "default"
        case .all: return "all"
        case [.portrait, .portraitUpsideDown]: return "portrait"
        case .portrait: return "portrait_up"
        case .portraitUpsideDown: return "portrait_down"
        case .landscape: return "landscape"
        case .landscapeLeft: return "landscape_left"
        case .landscapeRight: return "landscape_right"
        default: return "other"
        }
    }
}

private func stringField(_ payloadJson: String, _ key: String) -> String? {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let value = object[key] as? String,
          !value.isEmpty
    else { return nil }
    return value
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode screen orientation"}"#
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode screen orientation error"}"#
}
