import Foundation
import UIKit

/// Host plugin for `geeknative_clipboard`. One `invoke` entry, same JSON envelope as a native module.
public enum ClipboardPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        // HTML pasteboard writes deadlock if they run on the main thread: the system
        // converts the HTML on a queue that needs the main run loop.
        await Task.detached {
            switch method {
            case "get_string":
                return getString(payloadJson)
            case "set_string":
                return setString(payloadJson)
            case "has_string":
                return hasString(payloadJson)
            case "get_image":
                return getImage(payloadJson)
            case "set_image":
                return setImage(payloadJson)
            case "has_image":
                return hasImage(payloadJson)
            case "get_url":
                return getUrl(payloadJson)
            case "set_url":
                return setUrl(payloadJson)
            case "has_url":
                return hasUrl(payloadJson)
            case "take_clipboard_events":
                return takeEvents(payloadJson)
            default:
                return envelope(error: "method_not_found", message: "Unknown clipboard method '\(method)'")
            }
        }.value
    }
}

private func getString(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    let format = stringField(payload, "preferred_format") ?? "plain_text"
    guard format == "plain_text" || format == "html" else {
        return envelope(error: "invalid_argument", message: "preferred_format must be plain_text or html")
    }
    let board = UIPasteboard.general
    let generation = board.changeCount
    if format == "html" {
        if let html = ClipboardHtml.shared.html(matching: generation) { return envelope(data: html) }
        if let html = string(for: "public.html", on: board) { return envelope(data: html) }
        return envelope(data: board.string ?? "")
    }
    if let plain = ClipboardHtml.shared.plain(matching: generation) { return envelope(data: plain) }
    return envelope(data: board.string ?? "")
}

private func setString(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let text = payload["text"] as? String else {
        return envelope(error: "invalid_argument", message: "text must be a string")
    }
    let format = stringField(payload, "input_format") ?? "plain_text"
    guard format == "plain_text" || format == "html" else {
        return envelope(error: "invalid_argument", message: "input_format must be plain_text or html")
    }
    let plain = format == "html" ? htmlToPlain(text) : text
    var options: [UIPasteboard.OptionsKey: Any] = [:]
    if boolField(payload, "local_only") {
        options[.localOnly] = true
    }
    if let expires = numberField(payload, "expires_at") {
        options[.expirationDate] = Date(timeIntervalSince1970: expires.doubleValue / 1000)
    }
    let board = UIPasteboard.general
    // The system pasteboard stores the plain text. Writing public.html makes this
    // process wait forever for a representation callback, so the HTML itself is
    // kept for get_string until the pasteboard changes.
    board.setItems([["public.utf8-plain-text": plain]], options: options)
    let generation = board.changeCount
    if format == "html" {
        ClipboardHtml.shared.remember(html: text, plain: plain, image: nil, url: nil, generation: generation)
    } else {
        ClipboardHtml.shared.remember(html: nil, plain: plain, image: nil, url: nil, generation: generation)
    }
    ClipboardEventStore.shared.record(format == "html" ? ["plain_text", "html"] : ["plain_text"])
    return envelope(data: true)
}

private func hasString(_ payloadJson: String) -> String {
    guard object(payloadJson) != nil else { return badPayload() }
    let generation = UIPasteboard.general.changeCount
    if ClipboardHtml.shared.plain(matching: generation) != nil || ClipboardHtml.shared.html(matching: generation) != nil {
        return envelope(data: true)
    }
    let board = UIPasteboard.general
    let html = board.types.contains("public.html")
    return envelope(data: board.hasStrings || html)
}

private func getImage(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let format = stringField(payload, "format"), format == "png" || format == "jpeg" else {
        return envelope(error: "invalid_argument", message: "image format must be png or jpeg")
    }
    guard let quality = qualityField(payload) else {
        return envelope(error: "invalid_argument", message: "jpeg_quality must be between 0 and 1")
    }
    let board = UIPasteboard.general
    guard let image = ClipboardHtml.shared.image(matching: board.changeCount) ?? board.image else {
        return envelope(data: NSNull())
    }
    let encoded: Data?
    let mime: String
    if format == "jpeg" {
        encoded = image.jpegData(compressionQuality: quality)
        mime = "image/jpeg"
    } else {
        encoded = image.pngData()
        mime = "image/png"
    }
    guard let encoded else {
        return envelope(error: "copy_failure", message: "Failed to paste from clipboard: could not encode the image")
    }
    let width = Int((image.size.width * image.scale).rounded())
    let height = Int((image.size.height * image.scale).rounded())
    return envelope(data: [
        "data": "data:\(mime);base64,\(encoded.base64EncodedString())",
        "size": ["width": width, "height": height],
    ])
}

private func setImage(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let base64 = payload["base64"] as? String, !base64.isEmpty else {
        return envelope(error: "invalid_argument", message: "image base64 must not be empty")
    }
    guard let data = Data(base64Encoded: base64, options: [.ignoreUnknownCharacters]),
          let image = UIImage(data: data) else {
        return envelope(error: "copy_failure", message: "Failed to copy to clipboard: image is not a png or jpeg")
    }
    let board = UIPasteboard.general
    board.image = image
    ClipboardHtml.shared.remember(html: nil, plain: nil, image: image, url: nil, generation: board.changeCount)
    ClipboardEventStore.shared.record(["image"])
    return envelope(data: NSNull())
}

private func hasImage(_ payloadJson: String) -> String {
    guard object(payloadJson) != nil else { return badPayload() }
    if ClipboardHtml.shared.image(matching: UIPasteboard.general.changeCount) != nil { return envelope(data: true) }
    return envelope(data: UIPasteboard.general.hasImages)
}

private func getUrl(_ payloadJson: String) -> String {
    guard object(payloadJson) != nil else { return badPayload() }
    let board = UIPasteboard.general
    if let url = ClipboardHtml.shared.url(matching: board.changeCount) { return envelope(data: url) }
    if let url = board.url?.absoluteString {
        return envelope(data: url)
    }
    return envelope(data: NSNull())
}

private func setUrl(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let text = payload["url"] as? String, let url = absoluteUrl(text) else {
        return envelope(error: "invalid_argument", message: "url must be an absolute URL")
    }
    let board = UIPasteboard.general
    board.url = url
    ClipboardHtml.shared.remember(
        html: nil,
        plain: url.absoluteString,
        image: nil,
        url: url.absoluteString,
        generation: board.changeCount
    )
    ClipboardEventStore.shared.record(["url", "plain_text"])
    return envelope(data: NSNull())
}

private func hasUrl(_ payloadJson: String) -> String {
    guard object(payloadJson) != nil else { return badPayload() }
    if ClipboardHtml.shared.url(matching: UIPasteboard.general.changeCount) != nil { return envelope(data: true) }
    return envelope(data: UIPasteboard.general.hasURLs)
}

private func takeEvents(_ payloadJson: String) -> String {
    guard object(payloadJson) != nil else { return badPayload() }
    let events = ClipboardEventStore.shared.take(UIPasteboard.general)
    let body = events.map { ["content_types": $0] }
    return envelope(data: body)
}

private final class ClipboardHtml: @unchecked Sendable {
    static let shared = ClipboardHtml()
    private let lock = NSLock()
    private var cachedHtml: String?
    private var plainText: String?
    private var cachedImage: UIImage?
    private var cachedUrl: String?
    private var generation = -1

    func remember(html: String?, plain: String?, image: UIImage?, url: String?, generation: Int) {
        lock.lock()
        cachedHtml = html
        plainText = plain
        cachedImage = image
        cachedUrl = url
        self.generation = generation
        lock.unlock()
    }

    func image(matching generation: Int) -> UIImage? {
        lock.lock()
        defer { lock.unlock() }
        guard self.generation == generation else { return nil }
        return cachedImage
    }

    func url(matching generation: Int) -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard self.generation == generation else { return nil }
        return cachedUrl
    }

    func html(matching generation: Int) -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard self.generation == generation else { return nil }
        return cachedHtml
    }

    func plain(matching generation: Int) -> String? {
        lock.lock()
        defer { lock.unlock() }
        guard self.generation == generation else { return nil }
        return plainText
    }
}

private final class ClipboardEventStore: @unchecked Sendable {
    static let shared = ClipboardEventStore()

    private let lock = NSLock()
    private var events: [[String]] = []
    private var started = false
    private var pendingChange = false
    private var observer: NSObjectProtocol?

    func markChanged() {
        lock.lock()
        pendingChange = true
        lock.unlock()
    }

    func take(_ board: UIPasteboard) -> [[String]] {
        arm()
        lock.lock()
        let external = pendingChange && events.isEmpty
        pendingChange = false
        lock.unlock()
        if external {
            record(contentTypes(of: board))
        }
        lock.lock()
        let current = events
        events = []
        lock.unlock()
        return current
    }

    func record(_ types: [String]) {
        lock.lock()
        defer { lock.unlock() }
        events.append(types)
    }

    private func arm() {
        lock.lock()
        let shouldStart = !started
        if shouldStart {
            started = true
        }
        lock.unlock()
        guard shouldStart else { return }
        observer = NotificationCenter.default.addObserver(
            forName: UIPasteboard.changedNotification,
            object: nil,
            queue: nil
        ) { _ in
            // Reading the pasteboard from this callback deadlocks the next write.
            ClipboardEventStore.shared.markChanged()
        }
    }
}

private func contentTypes(of board: UIPasteboard) -> [String] {
    var types: [String] = []
    let html = board.types.contains("public.html")
    if board.hasStrings || html {
        types.append("plain_text")
    }
    if html {
        types.append("html")
    }
    if board.hasImages {
        types.append("image")
    }
    if board.hasURLs {
        types.append("url")
    }
    return types
}

private func string(for type: String, on board: UIPasteboard) -> String? {
    if let value = board.value(forPasteboardType: type) as? String, !value.isEmpty {
        return value
    }
    if let data = board.data(forPasteboardType: type), let value = String(data: data, encoding: .utf8), !value.isEmpty {
        return value
    }
    return nil
}

private func htmlToPlain(_ html: String) -> String {
    html.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        .replacingOccurrences(of: "&nbsp;", with: " ")
        .replacingOccurrences(of: "&amp;", with: "&")
        .replacingOccurrences(of: "&lt;", with: "<")
        .replacingOccurrences(of: "&gt;", with: ">")
        .replacingOccurrences(of: "&quot;", with: "\"")
        .replacingOccurrences(of: "&#39;", with: "'")
        .trimmingCharacters(in: .whitespacesAndNewlines)
}

private func absoluteUrl(_ value: String) -> URL? {
    guard let separator = value.range(of: "://") else { return nil }
    let scheme = value[..<separator.lowerBound]
    guard let first = scheme.first, first.isLetter else { return nil }
    guard scheme.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "+" || $0 == "." || $0 == "-" }) else { return nil }
    guard value.distance(from: separator.upperBound, to: value.endIndex) > 0 else { return nil }
    return URL(string: value)
}

private func object(_ payloadJson: String) -> [String: Any]? {
    let trimmed = payloadJson.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return [:] }
    guard let data = trimmed.data(using: .utf8),
          let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    return value
}

private func stringField(_ object: [String: Any], _ key: String) -> String? {
    object[key] as? String
}

private func boolField(_ object: [String: Any], _ key: String) -> Bool {
    object[key] as? Bool ?? false
}

private func numberField(_ object: [String: Any], _ key: String) -> NSNumber? {
    object[key] as? NSNumber
}

private func qualityField(_ object: [String: Any]) -> CGFloat? {
    guard object["jpeg_quality"] != nil else { return 1 }
    guard let number = object["jpeg_quality"] as? NSNumber else { return nil }
    let quality = number.doubleValue
    guard quality.isFinite, quality >= 0, quality <= 1 else { return nil }
    return CGFloat(quality)
}

private func badPayload() -> String {
    envelope(error: "invalid_argument", message: "clipboard payload is not JSON")
}

private func envelope(data: Any) -> String {
    let body: [String: Any] = ["ok": true, "data": data]
    guard let encoded = try? JSONSerialization.data(withJSONObject: body),
          let text = String(data: encoded, encoding: .utf8) else {
        return #"{"ok":false,"code":"internal","message":"Could not encode clipboard result"}"#
    }
    return text
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    guard let encoded = try? JSONSerialization.data(withJSONObject: body),
          let text = String(data: encoded, encoding: .utf8) else {
        return #"{"ok":false,"code":"internal","message":"Could not encode clipboard error"}"#
    }
    return text
}
