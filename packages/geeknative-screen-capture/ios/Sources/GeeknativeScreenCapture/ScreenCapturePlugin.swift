import Foundation
import UIKit

/// Host plugin for `geeknative_screen_capture`. One `invoke` entry, same JSON envelope as a native module.
public enum ScreenCapturePlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            ScreenCaptureHost.shared.invoke(method: method, payloadJson: payloadJson)
        }
    }
}

private final class ScreenCaptureHost: @unchecked Sendable {
    static let shared = ScreenCaptureHost()

    private var keys = Set<String>()
    private var canvas: SecureWindowCanvas?
    private var recordingOverlay: UIView?
    private var privacyOverlay: UIView?
    private var blurIntensity = 0.5
    private var detecting = false
    private var screenshotCount = 0
    private var screenshotObserver: NSObjectProtocol?
    private var captureObserver: NSObjectProtocol?
    private var keyWindowObserver: NSObjectProtocol?
    private var resignObserver: NSObjectProtocol?
    private var activeObserver: NSObjectProtocol?

    func invoke(method: String, payloadJson: String) -> String {
        let result: String
        switch method {
        case "is_available":
            result = envelope(ok: true)
        case "prevent_screen_capture":
            result = prevent(payloadJson)
        case "allow_screen_capture":
            result = allow(payloadJson)
        case "is_screen_capture_prevented":
            result = envelope(ok: !keys.isEmpty)
        case "is_screen_captured":
            result = envelope(ok: currentScreen()?.isCaptured ?? false)
        case "get_permission", "request_permission":
            result = envelope(ok: "granted")
        case "enable_screenshot_detection":
            result = enableDetection()
        case "disable_screenshot_detection":
            result = disableDetection()
        case "take_screenshot_events":
            let count = screenshotCount
            screenshotCount = 0
            result = envelope(ok: ["count": count])
        case "enable_app_switcher_protection":
            result = enableSwitcher(payloadJson)
        case "disable_app_switcher_protection":
            result = disableSwitcher()
        default:
            result = envelope(error: "method_not_found", message: "Unknown screen capture method '\(method)'")
        }
        if !keys.isEmpty {
            _ = attachCanvas()
        }
        return result
    }

    private func prevent(_ payloadJson: String) -> String {
        guard let key = stringField(payloadJson, "key") else {
            return envelope(error: "invalid_payload", message: "screen capture key must not be empty")
        }
        keys.insert(key)
        guard keyWindow() != nil else {
            keys.remove(key)
            if keys.isEmpty { releaseCapture() }
            return envelope(
                error: "screen_capture_unavailable",
                message: "Screenshots cannot be prevented because the app has no key window yet"
            )
        }
        guard attachCanvas() else {
            keys.remove(key)
            if keys.isEmpty { releaseCapture() }
            return envelope(
                error: "screen_capture_unavailable",
                message: "Screenshots cannot be prevented because the secure canvas could not be installed"
            )
        }
        watchCaptureChanges()
        return envelopeOk()
    }

    private func allow(_ payloadJson: String) -> String {
        guard let key = stringField(payloadJson, "key") else {
            return envelope(error: "invalid_payload", message: "screen capture key must not be empty")
        }
        keys.remove(key)
        if keys.isEmpty { releaseCapture() }
        return envelopeOk()
    }

    private func enableDetection() -> String {
        detecting = true
        guard screenshotObserver == nil else { return envelopeOk() }
        screenshotObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.userDidTakeScreenshotNotification,
            object: nil,
            queue: .main
        ) { _ in
            let host = ScreenCaptureHost.shared
            guard host.detecting else { return }
            host.screenshotCount += 1
        }
        return envelopeOk()
    }

    private func disableDetection() -> String {
        detecting = false
        if let screenshotObserver {
            NotificationCenter.default.removeObserver(screenshotObserver)
            self.screenshotObserver = nil
        }
        return envelopeOk()
    }

    private func enableSwitcher(_ payloadJson: String) -> String {
        guard let intensity = blurField(payloadJson) else {
            return envelope(error: "invalid_argument", message: "blur intensity must be a number between 0 and 1")
        }
        blurIntensity = intensity
        guard resignObserver == nil else { return envelopeOk() }
        resignObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { _ in
            ScreenCaptureHost.shared.showPrivacy()
        }
        activeObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { _ in
            ScreenCaptureHost.shared.hidePrivacy()
        }
        return envelopeOk()
    }

    private func disableSwitcher() -> String {
        if let resignObserver {
            NotificationCenter.default.removeObserver(resignObserver)
            self.resignObserver = nil
        }
        if let activeObserver {
            NotificationCenter.default.removeObserver(activeObserver)
            self.activeObserver = nil
        }
        hidePrivacy()
        return envelopeOk()
    }

    private func attachCanvas() -> Bool {
        guard let window = keyWindow() else { return false }
        if canvas?.window === window {
            updateRecordingOverlay()
            return true
        }
        guard let next = SecureWindowCanvas(protecting: window) else {
            updateRecordingOverlay()
            return canvas != nil
        }
        canvas?.restore()
        canvas = next
        updateRecordingOverlay()
        return true
    }

    private func releaseCapture() {
        canvas?.restore()
        canvas = nil
        hideRecordingOverlay()
        if let captureObserver {
            NotificationCenter.default.removeObserver(captureObserver)
            self.captureObserver = nil
        }
        if let keyWindowObserver {
            NotificationCenter.default.removeObserver(keyWindowObserver)
            self.keyWindowObserver = nil
        }
    }

    private func watchCaptureChanges() {
        guard captureObserver == nil else { return }
        captureObserver = NotificationCenter.default.addObserver(
            forName: UIScreen.capturedDidChangeNotification,
            object: nil,
            queue: .main
        ) { _ in
            ScreenCaptureHost.shared.updateRecordingOverlay()
        }
        keyWindowObserver = NotificationCenter.default.addObserver(
            forName: UIWindow.didBecomeKeyNotification,
            object: nil,
            queue: .main
        ) { _ in
            let host = ScreenCaptureHost.shared
            guard !host.keys.isEmpty else { return }
            _ = host.attachCanvas()
        }
    }

    private func updateRecordingOverlay() {
        guard !keys.isEmpty, let window = keyWindow(), window.screen.isCaptured else {
            hideRecordingOverlay()
            return
        }
        if recordingOverlay?.superview === window { return }
        let previous = recordingOverlay
        let overlay = UIView(frame: window.bounds)
        overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        overlay.backgroundColor = .black
        overlay.isUserInteractionEnabled = false
        overlay.layer.zPosition = 1
        window.addSubview(overlay)
        recordingOverlay = overlay
        previous?.removeFromSuperview()
    }

    private func hideRecordingOverlay() {
        recordingOverlay?.removeFromSuperview()
        recordingOverlay = nil
    }

    private func showPrivacy() {
        guard privacyOverlay == nil, let window = keyWindow() else { return }
        let overlay = privacyCover(for: window)
        overlay.frame = window.bounds
        overlay.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        overlay.isUserInteractionEnabled = false
        window.addSubview(overlay)
        privacyOverlay = overlay
    }

    private func privacyCover(for window: UIWindow) -> UIView {
        if UIAccessibility.isReduceTransparencyEnabled {
            let cover = UIView()
            cover.backgroundColor = .systemBackground
            return cover
        }
        return UIVisualEffectView(effect: UIBlurEffect(style: blurStyle(blurIntensity)))
    }

    private func hidePrivacy() {
        privacyOverlay?.removeFromSuperview()
        privacyOverlay = nil
    }

    private func currentScreen() -> UIScreen? {
        keyWindow()?.screen
    }

    private func keyWindow() -> UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        return scene?.windows.first { $0.isKeyWindow } ?? scene?.windows.first
    }

    private func blurStyle(_ intensity: Double) -> UIBlurEffect.Style {
        if intensity < 0.34 { return .systemThinMaterial }
        if intensity < 0.67 { return .systemMaterial }
        return .systemThickMaterial
    }
}

/// Hides a window from screenshots by placing its layer inside a secure text field's canvas.
/// The initializer either attaches completely or leaves the layer tree unchanged.
private final class SecureWindowCanvas {
    private let field: UITextField
    private let originalParent: CALayer
    private(set) weak var window: UIWindow?

    init?(protecting window: UIWindow) {
        guard let originalParent = window.layer.superlayer else { return nil }
        let field = UITextField()
        field.isSecureTextEntry = true
        field.isUserInteractionEnabled = false
        field.backgroundColor = .clear
        field.frame = window.bounds
        originalParent.addSublayer(field.layer)
        guard let canvas = field.layer.sublayers?.first else {
            field.layer.removeFromSuperlayer()
            return nil
        }
        window.layer.removeFromSuperlayer()
        canvas.addSublayer(window.layer)
        self.field = field
        self.originalParent = originalParent
        self.window = window
    }

    func restore() {
        if let window {
            window.layer.removeFromSuperlayer()
            originalParent.addSublayer(window.layer)
        }
        field.layer.removeFromSuperlayer()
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

/// Missing intensity defaults to 0.5. A value outside 0...1 returns nil.
private func blurField(_ payloadJson: String) -> Double? {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    if object["blur_intensity"] == nil { return 0.5 }
    guard let number = object["blur_intensity"] as? NSNumber else { return nil }
    let intensity = number.doubleValue
    if intensity < 0 || intensity > 1 { return nil }
    return intensity
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) }
        ?? #"{"ok":false,"code":"internal","message":"Could not encode screen capture"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) }
        ?? #"{"ok":false,"code":"internal","message":"Could not encode screen capture error"}"#
}
