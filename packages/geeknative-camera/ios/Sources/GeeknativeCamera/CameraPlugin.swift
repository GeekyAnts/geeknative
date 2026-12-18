import AVFoundation
import UIKit
import UniformTypeIdentifiers
import Vision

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
            return await capturePhoto(payloadJson)
        case "record_video":
            return await recordVideo(payloadJson)
        case "scan_barcode":
            return await scanBarcode(payloadJson)
        default:
            return envelope(error: "method_not_found", message: "Unknown camera method '\(method)'")
        }
    }
}

private func capturePhoto(_ payloadJson: String) async -> String {
    do {
        let photo = try await SystemCamera.shared.capture(front: payloadJson.contains("\"front\""))
        return envelope(ok: photo)
    } catch let error as CameraError {
        return envelope(error: error.code, message: error.message)
    } catch {
        return envelope(error: "camera_unavailable", message: error.localizedDescription)
    }
}

private func recordVideo(_ payloadJson: String) async -> String {
    let body = payloadObject(payloadJson)
    let front = (body["facing"] as? String) == "front"
    let maxDuration = TimeInterval(max(0, intValue(body["max_duration_seconds"])))
    let quality: UIImagePickerController.QualityType = (body["quality"] as? String) == "low" ? .typeLow : .typeHigh
    do {
        let video = try await SystemCamera.shared.record(front: front, maxDuration: maxDuration, quality: quality)
        return envelope(ok: video)
    } catch let error as CameraError {
        return envelope(error: error.code, message: error.message)
    } catch {
        return envelope(error: "camera_unavailable", message: error.localizedDescription)
    }
}

private func scanBarcode(_ payloadJson: String) async -> String {
    let body = payloadObject(payloadJson)
    let names = body["types"] as? [String] ?? []
    let symbologies: [VNBarcodeSymbology]
    do {
        symbologies = try barcodeSymbologies(names)
    } catch let error as CameraError {
        return envelope(error: error.code, message: error.message)
    } catch {
        return envelope(error: "invalid_payload", message: "Unknown barcode type")
    }
    do {
        let code = try await SystemCamera.shared.scan(
            front: (body["facing"] as? String) == "front",
            symbologies: symbologies
        )
        return envelope(ok: code)
    } catch let error as CameraError {
        return envelope(error: error.code, message: error.message)
    } catch {
        return envelope(error: "camera_unavailable", message: error.localizedDescription)
    }
}

private func payloadObject(_ json: String) -> [String: Any] {
    guard let data = json.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return [:]
    }
    return object
}

private func intValue(_ value: Any?) -> Int {
    switch value {
    case let number as Int: return number
    case let number as Double: return Int(number)
    case let number as NSNumber: return number.intValue
    default: return 0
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

    private enum Kind {
        case photo
        case video(maxDuration: TimeInterval, quality: UIImagePickerController.QualityType)
        case barcode([VNBarcodeSymbology])
    }

    private var kind: Kind = .photo

    func capture(front: Bool) async throws -> [String: Any] {
        kind = .photo
        return try await open(front: front)
    }

    func record(front: Bool, maxDuration: TimeInterval, quality: UIImagePickerController.QualityType) async throws -> [String: Any] {
        kind = .video(maxDuration: maxDuration, quality: quality)
        let audio = AVCaptureDevice.authorizationStatus(for: .audio)
        if audio == .notDetermined {
            _ = await AVCaptureDevice.requestAccess(for: .audio)
        }
        return try await open(front: front)
    }

    func scan(front: Bool, symbologies: [VNBarcodeSymbology]) async throws -> [String: Any] {
        kind = .barcode(symbologies)
        return try await open(front: front)
    }

    private func open(front: Bool) async throws -> [String: Any] {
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
        picker.allowsEditing = false
        picker.modalPresentationStyle = .fullScreen
        picker.delegate = self
        switch kind {
        case .photo, .barcode:
            picker.cameraCaptureMode = .photo
            picker.mediaTypes = [UTType.image.identifier]
        case let .video(maxDuration, quality):
            picker.mediaTypes = [UTType.movie.identifier]
            picker.cameraCaptureMode = .video
            picker.videoQuality = quality
            if maxDuration > 0 {
                picker.videoMaximumDuration = maxDuration
            }
        }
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
        let finishedKind = kind
        picker.dismiss(animated: true)
        switch finishedKind {
        case .video:
            guard let url = info[.mediaURL] as? URL else {
                continuation?.resume(throwing: CameraError(code: "camera_unavailable", message: "The camera returned no video"))
                return
            }
            Task {
                do {
                    continuation?.resume(returning: try await videoFile(url))
                } catch {
                    continuation?.resume(throwing: error)
                }
            }
        case .barcode(let symbologies):
            guard let image = info[.originalImage] as? UIImage else {
                continuation?.resume(throwing: CameraError(code: "camera_unavailable", message: "The camera returned no photo"))
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    continuation?.resume(returning: try firstBarcode(in: image, symbologies: symbologies))
                } catch {
                    continuation?.resume(throwing: error)
                }
            }
        case .photo:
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

func videoFile(_ source: URL) async throws -> [String: Any] {
    let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("geeknative-camera", isDirectory: true)
    try FileManager.default.createDirectory(at: caches, withIntermediateDirectories: true)
    let ext = source.pathExtension.isEmpty ? "mp4" : source.pathExtension
    let dest = caches.appendingPathComponent("clip-\(UUID().uuidString).\(ext)")
    if FileManager.default.fileExists(atPath: dest.path) {
        try FileManager.default.removeItem(at: dest)
    }
    try FileManager.default.copyItem(at: source, to: dest)
    let asset = AVURLAsset(url: dest)
    let duration = (try? await asset.load(.duration)).map { CMTimeGetSeconds($0) } ?? 0
    let tracks = (try? await asset.loadTracks(withMediaType: .video)) ?? []
    let size = (try? await tracks.first?.load(.naturalSize)) ?? .zero
    let mime = ext.lowercased() == "mov" ? "video/quicktime" : "video/mp4"
    return [
        "mime_type": mime,
        "uri": dest.absoluteString,
        "duration_ms": Int((duration * 1000).rounded()),
        "width": Int(abs(size.width).rounded()),
        "height": Int(abs(size.height).rounded()),
    ]
}

func barcodeSymbologies(_ names: [String]) throws -> [VNBarcodeSymbology] {
    try names.map { name in
        guard let symbology = barcodeSymbology(name) else {
            throw CameraError(code: "invalid_payload", message: "Unknown barcode type")
        }
        return symbology
    }
}

func barcodeSymbology(_ name: String) -> VNBarcodeSymbology? {
    switch name {
    case "qr": return .qr
    case "ean13": return .ean13
    case "ean8": return .ean8
    case "code128": return .code128
    case "code39": return .code39
    case "code93": return .code93
    case "upce": return .upce
    case "pdf417": return .pdf417
    case "aztec": return .aztec
    case "data_matrix": return .dataMatrix
    case "itf": return .itf14
    case "codabar": return .codabar
    default: return nil
    }
}

func barcodeType(_ symbology: VNBarcodeSymbology) -> String {
    switch symbology {
    case .qr: return "qr"
    case .ean13: return "ean13"
    case .ean8: return "ean8"
    case .code128: return "code128"
    case .code39: return "code39"
    case .code93: return "code93"
    case .upce: return "upce"
    case .pdf417: return "pdf417"
    case .aztec: return "aztec"
    case .dataMatrix: return "data_matrix"
    case .itf14: return "itf"
    case .codabar: return "codabar"
    default: return symbology.rawValue
    }
}

func firstBarcode(in image: UIImage, symbologies: [VNBarcodeSymbology]) throws -> [String: Any] {
    guard let cgImage = image.cgImage else {
        throw CameraError(code: "camera_unavailable", message: "The camera returned no photo")
    }
    let request = VNDetectBarcodesRequest()
    if !symbologies.isEmpty {
        request.symbologies = symbologies
    }
    let handler = VNImageRequestHandler(cgImage: cgImage, orientation: cgOrientation(image.imageOrientation))
    try handler.perform([request])
    guard let code = request.results?.first, let value = code.payloadStringValue, !value.isEmpty else {
        throw CameraError(code: "not_found", message: "No barcode was found")
    }
    return ["type": barcodeType(code.symbology), "value": value]
}

private func cgOrientation(_ orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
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
