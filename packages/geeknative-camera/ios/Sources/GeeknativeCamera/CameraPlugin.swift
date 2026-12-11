import AVFoundation
import UIKit

/// Host plugin for `geeknative_camera`. One `invoke` entry, same JSON envelope as a native module.
/// `capture_photo` opens the system camera and returns that photo as a high-quality JPEG.
public enum CameraPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "request_permission":
            return envelope(ok: await CameraAccess.requestPermission())
        case "get_permission":
            return envelope(ok: CameraAccess.permission())
        case "capture_photo":
            do {
                let photo = try await SystemCamera.shared.capture(front: payloadJson.contains("\"front\""))
                return envelope(ok: photo)
            } catch let error as CameraError {
                return envelope(error: error.code, message: error.message)
            } catch {
                return envelope(error: "camera_unavailable", message: error.localizedDescription)
            }
        default:
            return envelope(error: "method_not_found", message: "Unknown camera method '\(method)'")
        }
    }
}

struct CameraError: Error {
    let code: String
    let message: String
}

enum CameraAvailability {
    /// Tests set this so a simulator with a reported camera does not present the system prompt.
    static var overrideAvailable: Bool?

    static func isAvailable() async -> Bool {
        if let overrideAvailable { return overrideAvailable }
        return await MainActor.run { UIImagePickerController.isSourceTypeAvailable(.camera) }
    }
}

private enum CameraAccess {
    static func permission() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }

    static func requestPermission() async -> String {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        if status != .notDetermined { return permission() }
        let granted = await AVCaptureDevice.requestAccess(for: .video)
        return granted ? "granted" : "denied"
    }
}

/// Presents `UIImagePickerController` so the photo is the one the system camera takes.
private final class SystemCamera: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    static let shared = SystemCamera()
    private var continuation: CheckedContinuation<[String: Any], Error>?

    func capture(front: Bool) async throws -> [String: Any] {
        guard await CameraAvailability.isAvailable() else {
            throw CameraError(code: "camera_unavailable", message: "No camera is available")
        }
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        if status == .denied || status == .restricted {
            throw CameraError(code: "permission_denied", message: "camera permission was denied")
        }
        if status == .notDetermined {
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            if !granted {
                throw CameraError(code: "permission_denied", message: "camera permission was denied")
            }
        }
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.main.async {
                self.present(front: front, continuation: continuation)
            }
        }
    }

    private func present(front: Bool, continuation: CheckedContinuation<[String: Any], Error>) {
        if self.continuation != nil {
            continuation.resume(throwing: CameraError(code: "camera_unavailable", message: "A capture is already in progress"))
            return
        }
        guard let presenter = topViewController() else {
            continuation.resume(throwing: CameraError(code: "camera_unavailable", message: "Could not present the camera"))
            return
        }
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.cameraCaptureMode = .photo
        picker.allowsEditing = false
        picker.modalPresentationStyle = .fullScreen
        picker.delegate = self
        let device: UIImagePickerController.CameraDevice = front && UIImagePickerController.isCameraDeviceAvailable(.front) ? .front : .rear
        if UIImagePickerController.isCameraDeviceAvailable(device) {
            picker.cameraDevice = device
        }
        if UIImagePickerController.isFlashAvailable(for: picker.cameraDevice) {
            picker.cameraFlashMode = .auto
        }
        self.continuation = continuation
        presenter.present(picker, animated: true)
    }

    func imagePickerController(
        _ picker: UIImagePickerController,
        didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
        let continuation = takeContinuation()
        picker.dismiss(animated: true)
        guard let image = info[.originalImage] as? UIImage else {
            continuation?.resume(throwing: CameraError(code: "camera_unavailable", message: "The camera returned no photo"))
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                continuation?.resume(returning: try jpegPhoto(image))
            } catch {
                continuation?.resume(throwing: error)
            }
        }
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        let continuation = takeContinuation()
        picker.dismiss(animated: true)
        continuation?.resume(throwing: CameraError(code: "cancelled", message: "The camera was dismissed"))
    }

    private func takeContinuation() -> CheckedContinuation<[String: Any], Error>? {
        let continuation = self.continuation
        self.continuation = nil
        return continuation
    }
}

/// Draws the camera image upright and encodes it at a high JPEG quality. The picker's image keeps
/// its sensor orientation, and a second pass at 0.95 keeps the detail of that full-size photo.
func jpegPhoto(_ image: UIImage) throws -> [String: Any] {
    let pixels = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
    guard pixels.width >= 1, pixels.height >= 1 else {
        throw CameraError(code: "camera_unavailable", message: "The camera returned no photo")
    }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: pixels, format: format)
    let upright = renderer.image { _ in
        image.draw(in: CGRect(origin: .zero, size: pixels))
    }
    guard let data = upright.jpegData(compressionQuality: 0.95) else {
        throw CameraError(code: "camera_unavailable", message: "The camera returned no photo")
    }
    return [
        "mime_type": "image/jpeg",
        "width": Int(pixels.width.rounded()),
        "height": Int(pixels.height.rounded()),
        "base64": data.base64EncodedString(),
    ]
}

private func topViewController(base: UIViewController? = nil) -> UIViewController? {
    let base = base ?? keyWindow()?.rootViewController
    if let navigation = base as? UINavigationController {
        return topViewController(base: navigation.visibleViewController)
    }
    if let tab = base as? UITabBarController {
        return topViewController(base: tab.selectedViewController)
    }
    if let presented = base?.presentedViewController {
        return topViewController(base: presented)
    }
    return base
}

private func keyWindow() -> UIWindow? {
    UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
        .first { $0.isKeyWindow }
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode camera"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode camera error"}"#
}
