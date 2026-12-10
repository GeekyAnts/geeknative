import AVFoundation
import Foundation

/// Host plugin for `geeknative_camera`. One `invoke` entry, same JSON envelope as a native module.
public enum CameraPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "request_permission":
            return envelope(ok: await CameraHost.shared.requestPermission())
        case "get_permission":
            return envelope(ok: CameraHost.shared.permission())
        case "capture_photo":
            do {
                return envelope(ok: try await CameraHost.shared.capture(front: payloadJson.contains("\"front\"")))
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

private struct CameraError: Error {
    let code: String
    let message: String
}

private final class CameraHost: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    static let shared = CameraHost()
    private let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private let queue = DispatchQueue(label: "dev.geeknative.camera")
    private var waiter: CheckedContinuation<[String: Any], Error>?

    func permission() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }

    func requestPermission() async -> String {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        if status != .notDetermined { return permission() }
        let granted = await AVCaptureDevice.requestAccess(for: .video)
        return granted ? "granted" : "denied"
    }

    func capture(front: Bool) async throws -> [String: Any] {
        if permission() != "granted" {
            throw CameraError(code: "permission_denied", message: "camera permission was denied")
        }
        try configure(front: front)
        return try await withCheckedThrowingContinuation { continuation in
            queue.async {
                self.waiter = continuation
                if !self.session.isRunning { self.session.startRunning() }
                let settings = AVCapturePhotoSettings()
                self.output.capturePhoto(with: settings, delegate: self)
            }
        }
    }

    private func configure(front: Bool) throws {
        session.beginConfiguration()
        session.inputs.forEach { session.removeInput($0) }
        if !session.outputs.contains(output) {
            guard session.canAddOutput(output) else {
                session.commitConfiguration()
                throw CameraError(code: "camera_unavailable", message: "Could not add a photo output")
            }
            session.addOutput(output)
        }
        let position: AVCaptureDevice.Position = front ? .front : .back
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
            ?? AVCaptureDevice.default(for: .video) else {
            session.commitConfiguration()
            throw CameraError(code: "camera_unavailable", message: "No camera is available")
        }
        let input = try AVCaptureDeviceInput(device: device)
        guard session.canAddInput(input) else {
            session.commitConfiguration()
            throw CameraError(code: "camera_unavailable", message: "Could not open the camera")
        }
        session.addInput(input)
        session.commitConfiguration()
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let continuation = waiter
        waiter = nil
        if session.isRunning { session.stopRunning() }
        if let error {
            continuation?.resume(throwing: error)
            return
        }
        guard let data = photo.fileDataRepresentation() else {
            continuation?.resume(throwing: CameraError(code: "camera_unavailable", message: "The camera returned no photo"))
            return
        }
        let dimensions = photo.resolvedSettings.photoDimensions
        continuation?.resume(returning: [
            "mime_type": "image/jpeg",
            "width": Int(dimensions.width),
            "height": Int(dimensions.height),
            "base64": data.base64EncodedString(),
        ])
    }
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
