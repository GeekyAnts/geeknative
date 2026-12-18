import Foundation
import UIKit
import UniformTypeIdentifiers

/// Host plugin for `geeknative_sharing`. One `invoke` entry, same JSON envelope as a native module.
public enum SharingPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "is_available":
            return envelope(ok: true)
        case "share":
            return await SharingHost.shared.share(payloadJson)
        default:
            return envelope(error: "method_not_found", message: "Unknown sharing method '\(method)'")
        }
    }
}

struct ShareAnchor {
    var x: CGFloat?
    var y: CGFloat?
    var width: CGFloat?
    var height: CGFloat?
}

struct ShareParseFailure: Error {
    let code: String
    let message: String
}

struct ShareRequest {
    let url: URL
    let mimeType: String?
    let uti: String?
    let dialogTitle: String?
    let anchor: ShareAnchor?

    static func parse(_ payloadJson: String) -> Result<ShareRequest, ShareParseFailure> {
        guard let data = payloadJson.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return .failure(ShareParseFailure(code: "invalid_payload", message: "share payload is not JSON"))
        }
        guard let urlString = object["url"] as? String, !urlString.isEmpty else {
            return .failure(ShareParseFailure(code: "invalid_payload", message: "share needs a url"))
        }
        guard let url = URL(string: urlString) else {
            return .failure(ShareParseFailure(
                code: "invalid_payload",
                message: "Only local file URLs are supported (expected scheme to be 'file', got '')."
            ))
        }
        guard url.scheme == "file" else {
            return .failure(ShareParseFailure(
                code: "invalid_payload",
                message: "Only local file URLs are supported (expected scheme to be 'file', got '\(url.scheme ?? "")')."
            ))
        }
        if url.path.isEmpty {
            return .failure(ShareParseFailure(
                code: "invalid_payload",
                message: "Path component of the URL to share cannot be null."
            ))
        }
        if !FileManager.default.isReadableFile(atPath: url.path) {
            return .failure(ShareParseFailure(
                code: "permission_denied",
                message: "You don't have access to the provided file"
            ))
        }
        let anchorObject = object["anchor"] as? [String: Any]
        let anchor = anchorObject.map { row in
            ShareAnchor(
                x: cgFloat(row["x"]),
                y: cgFloat(row["y"]),
                width: cgFloat(row["width"]),
                height: cgFloat(row["height"])
            )
        }
        return .success(ShareRequest(
            url: url,
            mimeType: object["mime_type"] as? String,
            uti: object["uti"] as? String,
            dialogTitle: object["dialog_title"] as? String,
            anchor: anchor
        ))
    }
}

func preferredExtension(uti: String?, mimeType: String?) -> String? {
    if let uti, let type = UTType(uti), let ext = type.preferredFilenameExtension {
        return ext
    }
    if let mimeType, let type = UTType(mimeType: mimeType), let ext = type.preferredFilenameExtension {
        return ext
    }
    return nil
}

/// When `uti` or `mime_type` maps to a different extension, stage a hard link and append it.
/// The returned directory is the staged folder to delete after the sheet closes.
func prepareShareUrl(url: URL, uti: String?, mimeType: String?) -> (url: URL, stagedDirectory: URL?) {
    guard let ext = preferredExtension(uti: uti, mimeType: mimeType), ext != url.pathExtension else {
        return (url, nil)
    }
    guard let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
        return (url, nil)
    }
    let directory = cache
        .appendingPathComponent("geeknative-sharing-tmp", isDirectory: true)
        .appendingPathComponent(UUID().uuidString, isDirectory: true)
    let base = url.lastPathComponent.isEmpty ? "sharing-item" : url.lastPathComponent
    let link = directory.appendingPathComponent(base).appendingPathExtension(ext)
    do {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        do {
            try FileManager.default.linkItem(at: url, to: link)
        } catch {
            try FileManager.default.copyItem(at: url, to: link)
        }
        return (link, directory)
    } catch {
        try? FileManager.default.removeItem(at: directory)
        return (url, nil)
    }
}

private func cgFloat(_ value: Any?) -> CGFloat? {
    guard let number = value as? NSNumber else { return nil }
    return CGFloat(truncating: number)
}

@MainActor
final class SharingHost {
    static let shared = SharingHost()
    private var presenting = false

    var hasPresenter: Bool { topViewController() != nil }

    func share(_ payloadJson: String) async -> String {
        switch ShareRequest.parse(payloadJson) {
        case .failure(let failure):
            return envelope(error: failure.code, message: failure.message)
        case .success(let request):
            let prepared = prepareShareUrl(url: request.url, uti: request.uti, mimeType: request.mimeType)
            guard let presenter = topViewController() else {
                removeStaged(prepared.stagedDirectory)
                return envelope(error: "unavailable", message: "Cannot determine currently presented view controller")
            }
            guard !presenting else {
                removeStaged(prepared.stagedDirectory)
                return envelope(error: "sharing_in_progress", message: "Another share request is being processed now.")
            }
            let controller = UIActivityViewController(activityItems: [prepared.url], applicationActivities: nil)
            controller.title = request.dialogTitle
            let frame = presenter.view.bounds
            controller.popoverPresentationController?.sourceView = presenter.view
            controller.popoverPresentationController?.sourceRect = CGRect(
                x: request.anchor?.x ?? frame.midX,
                y: request.anchor?.y ?? frame.maxY,
                width: request.anchor?.width ?? 0,
                height: request.anchor?.height ?? 0
            )
            presenting = true
            presenter.present(controller, animated: true)
            return await withCheckedContinuation { continuation in
                controller.completionWithItemsHandler = { _, _, _, _ in
                    self.removeStaged(prepared.stagedDirectory)
                    self.presenting = false
                    continuation.resume(returning: envelope(ok: NSNull()))
                }
            }
        }
    }

    private func removeStaged(_ directory: URL?) {
        guard let directory else { return }
        try? FileManager.default.removeItem(at: directory)
    }

    private func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var controller = scene?.windows.first { $0.isKeyWindow }?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
    }
}

func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode sharing"}"#
}

func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode sharing error"}"#
}
