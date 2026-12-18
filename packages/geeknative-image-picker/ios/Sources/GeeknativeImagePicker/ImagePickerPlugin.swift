import AVFoundation
import Photos
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// Host plugin for `geeknative_image_picker`. One `invoke` entry, same JSON envelope as a native module.
/// The library uses `PHPickerViewController`. A single image with editing uses `UIImagePickerController`.
/// The camera uses `UIImagePickerController`.
public enum ImagePickerPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "request_camera_permission":
            return envelope(ok: await CameraAccess.requestPermission())
        case "get_camera_permission":
            return envelope(ok: CameraAccess.permission())
        case "request_media_library_permission":
            return envelope(ok: await LibraryAccess.requestPermission())
        case "get_media_library_permission":
            return envelope(ok: LibraryAccess.permission())
        case "launch_camera":
            return await launch(payloadJson, camera: true)
        case "launch_library":
            return await launch(payloadJson, camera: false)
        default:
            return envelope(error: "method_not_found", message: "Unknown image_picker method '\(method)'")
        }
    }

    private static func launch(_ payloadJson: String, camera: Bool) async -> String {
        guard let options = PickOptions.parse(payloadJson) else {
            return envelope(error: "unavailable", message: "The pick options could not be read")
        }
        do {
            let assets = try await SystemImagePicker.shared.pick(options: options, camera: camera)
            return envelope(ok: ["canceled": assets == nil, "assets": assets ?? []] as [String: Any])
        } catch let error as PickerError {
            return envelope(error: error.code, message: error.message)
        } catch {
            return envelope(error: "unavailable", message: error.localizedDescription)
        }
    }
}

struct PickerError: Error {
    let code: String
    let message: String
}

struct PickOptions {
    var mediaTypes: String
    var allowsMultiple: Bool
    var selectionLimit: Int
    var quality: Double
    var includeBase64: Bool
    var cameraFacing: String
    var allowsEditing: Bool

    /// Multiple selection wins. The system crop UI only edits one image.
    var editingApplies: Bool { allowsEditing && !allowsMultiple }

    static func parse(_ json: String) -> PickOptions? {
        guard let data = json.data(using: .utf8),
              let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        let quality = (body["quality"] as? NSNumber)?.doubleValue ?? 1
        return PickOptions(
            mediaTypes: body["media_types"] as? String ?? "images",
            allowsMultiple: body["allows_multiple"] as? Bool ?? false,
            selectionLimit: (body["selection_limit"] as? NSNumber)?.intValue ?? 0,
            quality: quality.isFinite ? min(1, max(0, quality)) : 1,
            includeBase64: body["include_base64"] as? Bool ?? false,
            cameraFacing: (body["camera_facing"] as? String) == "front" ? "front" : "back",
            allowsEditing: body["allows_editing"] as? Bool ?? false
        )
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

private enum LibraryAccess {
    static func permission() -> String {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .authorized, .limited: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }

    static func requestPermission() async -> String {
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        if status != .notDetermined { return permission() }
        let updated = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        switch updated {
        case .authorized, .limited: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }
}

private final class SystemImagePicker: NSObject, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    static let shared = SystemImagePicker()
    private var continuation: CheckedContinuation<[[String: Any]]?, Error>?
    private var options = PickOptions.parse("{}")!

    func pick(options: PickOptions, camera: Bool) async throws -> [[String: Any]]? {
        if camera {
            let status = AVCaptureDevice.authorizationStatus(for: .video)
            if status == .denied || status == .restricted {
                throw PickerError(code: "permission_denied", message: "camera permission was denied")
            }
            if status == .notDetermined {
                let granted = await AVCaptureDevice.requestAccess(for: .video)
                if !granted {
                    throw PickerError(code: "permission_denied", message: "camera permission was denied")
                }
            }
            let available = await MainActor.run { UIImagePickerController.isSourceTypeAvailable(.camera) }
            if !available {
                throw PickerError(code: "unavailable", message: "No camera is available")
            }
        }
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.main.async {
                self.present(options: options, camera: camera, continuation: continuation)
            }
        }
    }

    private func present(options: PickOptions, camera: Bool, continuation: CheckedContinuation<[[String: Any]]?, Error>) {
        if self.continuation != nil {
            continuation.resume(throwing: PickerError(code: "unavailable", message: "A pick is already in progress"))
            return
        }
        guard let presenter = topViewController() else {
            continuation.resume(throwing: PickerError(code: "unavailable", message: "Could not present the picker"))
            return
        }
        self.options = options
        self.continuation = continuation
        if camera || options.editingApplies {
            let picker = UIImagePickerController()
            picker.sourceType = camera ? .camera : .photoLibrary
            picker.mediaTypes = typeIdentifiers(options.mediaTypes)
            picker.allowsEditing = options.editingApplies
            picker.delegate = self
            if camera {
                let device: UIImagePickerController.CameraDevice = options.cameraFacing == "front" ? .front : .rear
                if UIImagePickerController.isCameraDeviceAvailable(device) {
                    picker.cameraDevice = device
                }
                picker.cameraCaptureMode = options.mediaTypes == "videos" ? .video : .photo
            }
            presenter.present(picker, animated: true)
            return
        }
        var configuration = PHPickerConfiguration(photoLibrary: .shared())
        configuration.filter = filter(options.mediaTypes)
        configuration.selectionLimit = options.allowsMultiple ? options.selectionLimit : 1
        configuration.preferredAssetRepresentationMode = .current
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = self
        presenter.present(picker, animated: true)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        let continuation = takeContinuation()
        let options = self.options
        picker.dismiss(animated: true)
        if results.isEmpty {
            continuation?.resume(returning: nil)
            return
        }
        Task {
            var assets: [[String: Any]] = []
            for result in results {
                if let asset = await load(result.itemProvider, options: options) {
                    assets.append(asset)
                }
            }
            if assets.isEmpty {
                continuation?.resume(returning: nil)
            } else {
                continuation?.resume(returning: assets)
            }
        }
    }

    func imagePickerController(
        _ picker: UIImagePickerController,
        didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
    ) {
        let continuation = takeContinuation()
        let options = self.options
        picker.dismiss(animated: true)
        let mediaType = info[.mediaType] as? String
        if mediaType == UTType.movie.identifier, let url = info[.mediaURL] as? URL {
            if let asset = storeFile(url, kind: "video", mime: "video/mp4", options: options) {
                continuation?.resume(returning: [asset])
            } else {
                continuation?.resume(returning: nil)
            }
            return
        }
        let image = (options.editingApplies ? info[.editedImage] : nil) as? UIImage ?? info[.originalImage] as? UIImage
        guard let image, let asset = storeImage(image, options: options) else {
            continuation?.resume(throwing: PickerError(code: "unavailable", message: "The picker returned no image"))
            return
        }
        continuation?.resume(returning: [asset])
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        let continuation = takeContinuation()
        picker.dismiss(animated: true)
        continuation?.resume(returning: nil)
    }

    private func load(_ provider: NSItemProvider, options: PickOptions) async -> [String: Any]? {
        if provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier), options.mediaTypes != "images" {
            return await loadFile(provider, type: UTType.movie, kind: "video", mime: "video/mp4", options: options)
        }
        return await withCheckedContinuation { continuation in
            provider.loadObject(ofClass: UIImage.self) { object, _ in
                guard let image = object as? UIImage else {
                    continuation.resume(returning: nil)
                    return
                }
                continuation.resume(returning: storeImage(image, options: options))
            }
        }
    }

    private func loadFile(
        _ provider: NSItemProvider,
        type: UTType,
        kind: String,
        mime: String,
        options: PickOptions
    ) async -> [String: Any]? {
        await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url else {
                    continuation.resume(returning: nil)
                    return
                }
                let ext = url.pathExtension.isEmpty ? "mov" : url.pathExtension
                let dest = cacheDirectory().appendingPathComponent("pick-\(UUID().uuidString).\(ext)")
                do {
                    try? FileManager.default.removeItem(at: dest)
                    try FileManager.default.copyItem(at: url, to: dest)
                    continuation.resume(returning: storeFile(dest, kind: kind, mime: mime, options: options))
                } catch {
                    continuation.resume(returning: nil)
                }
            }
        }
    }

    private func takeContinuation() -> CheckedContinuation<[[String: Any]]?, Error>? {
        let continuation = self.continuation
        self.continuation = nil
        return continuation
    }
}

private func typeIdentifiers(_ mediaTypes: String) -> [String] {
    switch mediaTypes {
    case "videos": return [UTType.movie.identifier]
    case "all": return [UTType.image.identifier, UTType.movie.identifier]
    default: return [UTType.image.identifier]
    }
}

private func filter(_ mediaTypes: String) -> PHPickerFilter {
    switch mediaTypes {
    case "videos": return .videos
    case "all": return .any(of: [.images, .videos])
    default: return .images
    }
}

private func storeImage(_ image: UIImage, options: PickOptions) -> [String: Any]? {
    let pixels = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
    guard pixels.width >= 1, pixels.height >= 1 else { return nil }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let renderer = UIGraphicsImageRenderer(size: pixels, format: format)
    let upright = renderer.image { _ in
        image.draw(in: CGRect(origin: .zero, size: pixels))
    }
    let quality = CGFloat(options.quality)
    guard let data = upright.jpegData(compressionQuality: quality) else { return nil }
    let url = cacheDirectory().appendingPathComponent("pick-\(UUID().uuidString).jpg")
    do {
        try data.write(to: url)
    } catch {
        return nil
    }
    return asset(
        url: url,
        width: Int(pixels.width.rounded()),
        height: Int(pixels.height.rounded()),
        mime: "image/jpeg",
        kind: "image",
        bytes: data,
        includeBase64: options.includeBase64
    )
}

private func storeFile(_ url: URL, kind: String, mime: String, options: PickOptions) -> [String: Any]? {
    guard let data = try? Data(contentsOf: url) else { return nil }
    return asset(url: url, width: 0, height: 0, mime: mime, kind: kind, bytes: data, includeBase64: options.includeBase64)
}

private func asset(
    url: URL,
    width: Int,
    height: Int,
    mime: String,
    kind: String,
    bytes: Data,
    includeBase64: Bool
) -> [String: Any] {
    let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? bytes.count
    return [
        "uri": url.absoluteString,
        "width": width,
        "height": height,
        "mime_type": mime,
        "kind": kind,
        "file_name": url.lastPathComponent,
        "file_size": size,
        "duration_ms": NSNull(),
        "base64": includeBase64 ? bytes.base64EncodedString() : NSNull(),
    ]
}

private func cacheDirectory() -> URL {
    let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("geeknative-image-picker", isDirectory: true)
    try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
    return base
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
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode image picker"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode image picker error"}"#
}
