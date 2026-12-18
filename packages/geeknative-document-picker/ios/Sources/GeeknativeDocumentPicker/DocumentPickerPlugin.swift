import UIKit
import UniformTypeIdentifiers

/// Host plugin for `geeknative_document_picker`. One `invoke` entry, same JSON envelope as a native module.
/// Opens `UIDocumentPickerViewController`. `copy_to_cache` uses `asCopy`.
public enum DocumentPickerPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        guard method == "pick" else {
            return envelope(error: "method_not_found", message: "Unknown document_picker method '\(method)'")
        }
        guard let options = DocumentPickOptions.parse(payloadJson) else {
            return envelope(error: "unavailable", message: "The pick options could not be read")
        }
        do {
            let assets = try await SystemDocumentPicker.shared.pick(options: options)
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

struct DocumentPickOptions {
    var types: [String]
    var multiple: Bool
    var copyToCache: Bool

    static func parse(_ json: String) -> DocumentPickOptions? {
        guard let data = json.data(using: .utf8),
              let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        let raw = body["types"] as? [String] ?? []
        return DocumentPickOptions(
            types: raw,
            multiple: body["multiple"] as? Bool ?? false,
            copyToCache: body["copy_to_cache"] as? Bool ?? true
        )
    }

    var contentTypes: [UTType] {
        let mapped = types.compactMap { token -> UTType? in
            if token.contains("/") { return UTType(mimeType: token) }
            let ext = token.hasPrefix(".") ? String(token.dropFirst()) : token
            return UTType(filenameExtension: ext)
        }
        return mapped.isEmpty ? [.item] : mapped
    }
}

private final class SystemDocumentPicker: NSObject, UIDocumentPickerDelegate {
    static let shared = SystemDocumentPicker()
    private var continuation: CheckedContinuation<[[String: Any]]?, Error>?

    func pick(options: DocumentPickOptions) async throws -> [[String: Any]]? {
        try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.main.async {
                self.present(options: options, continuation: continuation)
            }
        }
    }

    private func present(options: DocumentPickOptions, continuation: CheckedContinuation<[[String: Any]]?, Error>) {
        if self.continuation != nil {
            continuation.resume(throwing: PickerError(code: "unavailable", message: "A pick is already in progress"))
            return
        }
        guard let presenter = topViewController() else {
            continuation.resume(throwing: PickerError(code: "unavailable", message: "Could not present the picker"))
            return
        }
        self.continuation = continuation
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: options.contentTypes, asCopy: options.copyToCache)
        picker.allowsMultipleSelection = options.multiple
        picker.delegate = self
        presenter.present(picker, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        let continuation = takeContinuation()
        controller.dismiss(animated: true)
        if urls.isEmpty {
            continuation?.resume(returning: nil)
            return
        }
        let assets = urls.map { url -> [String: Any] in
            let values = try? url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
            let mime = values?.contentType?.preferredMIMEType ?? "application/octet-stream"
            var asset: [String: Any] = [
                "uri": url.absoluteString,
                "name": url.lastPathComponent,
                "mime_type": mime,
            ]
            if let size = values?.fileSize { asset["size"] = size } else { asset["size"] = NSNull() }
            return asset
        }
        continuation?.resume(returning: assets)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        let continuation = takeContinuation()
        controller.dismiss(animated: true)
        continuation?.resume(returning: nil)
    }

    private func takeContinuation() -> CheckedContinuation<[[String: Any]]?, Error>? {
        let continuation = self.continuation
        self.continuation = nil
        return continuation
    }
}

private func topViewController() -> UIViewController? {
    guard let root = keyWindow()?.rootViewController else { return nil }
    return topViewController(base: root)
}

private func topViewController(base: UIViewController) -> UIViewController {
    if let presented = base.presentedViewController { return topViewController(base: presented) }
    if let navigation = base as? UINavigationController, let visible = navigation.visibleViewController {
        return topViewController(base: visible)
    }
    if let tab = base as? UITabBarController, let selected = tab.selectedViewController {
        return topViewController(base: selected)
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
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode document picker"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode document picker error"}"#
}
