import CryptoKit
import Foundation

/// Host plugin for `geeknative_file_system`. One `invoke` entry, same JSON envelope as a native module.
/// Document and cache come from `FileManager`. The app bundle is read-only.
public enum FileSystemPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        let payload = (try? JSONSerialization.jsonObject(with: Data(payloadJson.utf8))) as? [String: Any] ?? {
            if payloadJson.isEmpty { return [:] }
            return nil
        }()
        guard let payload else {
            return envelope(error: "invalid_argument", message: "Payload is not JSON")
        }
        do {
            switch method {
            case "get_paths":
                return envelope(ok: try paths())
            case "get_disk_space":
                return envelope(ok: try diskSpace())
            case "file_create":
                try createFile(payload)
                return envelope(ok: nil)
            case "file_write":
                try writeFile(payload)
                return envelope(ok: nil)
            case "file_read_text":
                return envelope(ok: String(decoding: try readBytes(requireUri(payload)), as: UTF8.self))
            case "file_read_bytes":
                return envelope(ok: try readBytes(requireUri(payload)).base64EncodedString())
            case "file_delete":
                try remove(requireUri(payload), file: true)
                return envelope(ok: nil)
            case "file_info":
                return envelope(ok: try info(requireUri(payload), file: true, md5: payload["md5"] as? Bool ?? false))
            case "file_copy":
                try transfer(payload, file: true, move: false)
                return envelope(ok: nil)
            case "file_move":
                try transfer(payload, file: true, move: true)
                return envelope(ok: nil)
            case "file_rename":
                try rename(payload, file: true)
                return envelope(ok: nil)
            case "directory_create":
                try createDirectory(payload)
                return envelope(ok: nil)
            case "directory_delete":
                try remove(requireUri(payload), file: false)
                return envelope(ok: nil)
            case "directory_list":
                return envelope(ok: try list(requireUri(payload)))
            case "directory_info":
                return envelope(ok: try info(requireUri(payload), file: false, md5: false))
            case "directory_copy":
                try transfer(payload, file: false, move: false)
                return envelope(ok: nil)
            case "directory_move":
                try transfer(payload, file: false, move: true)
                return envelope(ok: nil)
            case "directory_rename":
                try rename(payload, file: false)
                return envelope(ok: nil)
            default:
                return envelope(error: "method_not_found", message: "Unknown file_system method '\(method)'")
            }
        } catch let error as Failure {
            return envelope(error: error.code, message: error.message)
        } catch {
            return envelope(error: "io_error", message: error.localizedDescription)
        }
    }
}

private struct Failure: Error {
    let code: String
    let message: String
}

private struct Roots {
    let document: URL
    let cache: URL
    let bundle: URL
}

private func roots() throws -> Roots {
    Roots(
        document: try storageURL(.documentDirectory),
        cache: try storageURL(.cachesDirectory),
        bundle: canonical(Bundle.main.bundleURL)
    )
}

private func storageURL(_ directory: FileManager.SearchPathDirectory) throws -> URL {
    guard let url = FileManager.default.urls(for: directory, in: .userDomainMask).first else {
        throw Failure(code: "io_error", message: "Storage directory is unavailable")
    }
    return canonical(url)
}

private func paths() throws -> [String: Any] {
    let current = try roots()
    return [
        "document": uriString(current.document),
        "cache": uriString(current.cache),
        "bundle": uriString(current.bundle),
    ]
}

private func diskSpace() throws -> [String: Any] {
    let url = try roots().document
    // URL resource values throw in some simulator test hosts.
    if let values = try? url.resourceValues(forKeys: [
        .volumeAvailableCapacityKey,
        .volumeAvailableCapacityForImportantUsageKey,
        .volumeTotalCapacityKey,
    ]) {
        let available = values.volumeAvailableCapacity
            ?? values.volumeAvailableCapacityForImportantUsage.map { Int($0) }
        if available != nil || values.volumeTotalCapacity != nil {
            return [
                "available": available.map { NSNumber(value: $0) } ?? NSNull(),
                "total": values.volumeTotalCapacity.map { NSNumber(value: $0) } ?? NSNull(),
            ]
        }
    }
    // attributesOfFileSystem can also throw in a unit-test host. Nulls mean the platform cannot report space.
    for path in [url.path, NSHomeDirectory()] {
        if let attrs = try? FileManager.default.attributesOfFileSystem(forPath: path) {
            return [
                "available": attrs[.systemFreeSize] as? NSNumber ?? NSNull(),
                "total": attrs[.systemSize] as? NSNumber ?? NSNull(),
            ]
        }
    }
    return [
        "available": NSNull(),
        "total": NSNull(),
    ]
}

private func createFile(_ payload: [String: Any]) throws {
    let url = try locate(requireUri(payload), mutating: true)
    if isStorageRoot(url) || kind(of: url) == "directory" {
        throw Failure(code: "not_a_file", message: "Path is a directory")
    }
    if kind(of: url) == "file" {
        if payload["overwrite"] as? Bool != true {
            throw Failure(code: "already_exists", message: "Path already exists")
        }
        try Data().write(to: url, options: .atomic)
        return
    }
    try ensureParent(url, intermediates: payload["intermediates"] as? Bool == true)
    if !FileManager.default.createFile(atPath: url.path, contents: Data()) {
        throw Failure(code: "io_error", message: "Could not create the file")
    }
}

private func writeFile(_ payload: [String: Any]) throws {
    let hasText = payload["text"] is String
    let hasBase64 = payload["base64"] is String
    if hasText == hasBase64 {
        throw Failure(code: "invalid_argument", message: "file_write needs exactly one of text or base64")
    }
    let bytes: Data
    if let text = payload["text"] as? String {
        bytes = Data(text.utf8)
    } else {
        bytes = try decodeBase64(payload["base64"] as? String ?? "")
    }
    let url = try locate(requireUri(payload), mutating: true)
    guard kind(of: url) != nil else { throw Failure(code: "not_found", message: "Path does not exist") }
    if kind(of: url) == "directory" { throw Failure(code: "not_a_file", message: "Path is a directory") }
    try bytes.write(to: url, options: .atomic)
}

private func readBytes(_ uri: String) throws -> Data {
    let url = try locate(uri, mutating: false)
    guard kind(of: url) != nil else { throw Failure(code: "not_found", message: "Path does not exist") }
    if kind(of: url) == "directory" { throw Failure(code: "not_a_file", message: "Path is a directory") }
    return try Data(contentsOf: url)
}

private func remove(_ uri: String, file: Bool) throws {
    let url = try locate(uri, mutating: true)
    if !file && isStorageRoot(url) { throw Failure(code: "invalid_argument", message: "Cannot delete a storage root") }
    guard let current = kind(of: url) else { throw Failure(code: "not_found", message: "Path does not exist") }
    if file {
        if current == "directory" { throw Failure(code: "not_a_file", message: "Path is a directory") }
    } else if current == "file" {
        throw Failure(code: "not_a_directory", message: "Path is not a directory")
    }
    try FileManager.default.removeItem(at: url)
}

private func info(_ uri: String, file: Bool, md5: Bool) throws -> [String: Any] {
    let url = try locate(uri, mutating: false)
    guard let current = kind(of: url) else { return emptyInfo(uriString(url)) }
    if file && current == "directory" { throw Failure(code: "not_a_file", message: "Path is a directory") }
    if !file && current == "file" { throw Failure(code: "not_a_directory", message: "Path is not a directory") }
    let values = try url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey, .creationDateKey])
    var digest: Any = NSNull()
    if md5 && current == "file" {
        digest = md5Hex(try Data(contentsOf: url))
    }
    return [
        "exists": true,
        "uri": uriString(url),
        "size": current == "file" ? NSNumber(value: values.fileSize ?? 0) : NSNull(),
        "modification_time": values.contentModificationDate.map { NSNumber(value: $0.timeIntervalSince1970) } ?? NSNull(),
        "creation_time": values.creationDate.map { NSNumber(value: $0.timeIntervalSince1970) } ?? NSNull(),
        "md5": digest,
    ]
}

private func createDirectory(_ payload: [String: Any]) throws {
    let url = try locate(requireUri(payload), mutating: true)
    if let current = kind(of: url) {
        if current == "file" { throw Failure(code: "not_a_directory", message: "Path is not a directory") }
        if payload["overwrite"] as? Bool != true {
            throw Failure(code: "already_exists", message: "Path already exists")
        }
        return
    }
    let intermediates = payload["intermediates"] as? Bool == true
    if !intermediates { try ensureParent(url, intermediates: false) }
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: intermediates)
}

private func list(_ uri: String) throws -> [[String: Any]] {
    let url = try locate(uri, mutating: false)
    guard let current = kind(of: url) else { throw Failure(code: "not_found", message: "Path does not exist") }
    if current == "file" { throw Failure(code: "not_a_directory", message: "Path is not a directory") }
    let children = try FileManager.default.contentsOfDirectory(at: url, includingPropertiesForKeys: [.isDirectoryKey])
    return try children.sorted { $0.lastPathComponent < $1.lastPathComponent }.map { child in
        let values = try child.resourceValues(forKeys: [.isDirectoryKey])
        return [
            "uri": uriString(canonical(child)),
            "name": child.lastPathComponent,
            "kind": values.isDirectory == true ? "directory" : "file",
        ]
    }
}

private func transfer(_ payload: [String: Any], file: Bool, move: Bool) throws {
    guard let from = payload["from"] as? String, let to = payload["to"] as? String, !from.isEmpty, !to.isEmpty else {
        throw Failure(code: "invalid_argument", message: "from and to must be file:// paths")
    }
    let source = try locate(from, mutating: move)
    let destination = try locate(to, mutating: true)
    if !file && isStorageRoot(destination) {
        throw Failure(code: "invalid_argument", message: "Cannot replace a storage root")
    }
    if sameOrInside(source, destination) { throw Failure(code: "io_error", message: "Cannot copy a path into itself") }
    guard let current = kind(of: source) else { throw Failure(code: "not_found", message: "Path does not exist") }
    if file && current == "directory" { throw Failure(code: "not_a_file", message: "Path is a directory") }
    if !file && current == "file" { throw Failure(code: "not_a_directory", message: "Path is not a directory") }
    if kind(of: destination) != nil { throw Failure(code: "already_exists", message: "Path already exists") }
    try ensureParent(destination, intermediates: false)
    if move {
        try FileManager.default.moveItem(at: source, to: destination)
    } else {
        try FileManager.default.copyItem(at: source, to: destination)
    }
}

private func rename(_ payload: [String: Any], file: Bool) throws {
    guard let name = payload["name"] as? String, isSingleSegment(name) else {
        throw Failure(code: "invalid_argument", message: "name must be a single path segment")
    }
    let source = try locate(requireUri(payload), mutating: true)
    if isStorageRoot(source) { throw Failure(code: "invalid_argument", message: "Cannot rename a storage root") }
    let destination = canonical(source.deletingLastPathComponent().appendingPathComponent(name))
    _ = try locate(uriString(destination), mutating: true)
    try transfer(["from": uriString(source), "to": uriString(destination)], file: file, move: true)
}

private func ensureParent(_ url: URL, intermediates: Bool) throws {
    let parent = canonical(url.deletingLastPathComponent())
    if kind(of: parent) == "directory" { return }
    if kind(of: parent) == "file" { throw Failure(code: "not_a_directory", message: "Path is not a directory") }
    if !intermediates { throw Failure(code: "not_found", message: "Parent directory does not exist") }
    try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
}

private func locate(_ uri: String, mutating: Bool) throws -> URL {
    let url = try parse(uri)
    let current = try roots()
    if contains(current.document, url) || contains(current.cache, url) { return url }
    if contains(current.bundle, url) {
        if mutating { throw Failure(code: "read_only", message: "The app bundle is read-only") }
        return url
    }
    throw Failure(code: "path_escapes_root", message: "Path is outside document, cache, and bundle")
}

private func parse(_ uri: String) throws -> URL {
    guard uri.hasPrefix("file://") else {
        throw Failure(code: "invalid_argument", message: "URI must be a file:// path")
    }
    var path = String(uri.dropFirst("file://".count))
    if path.hasPrefix("localhost") { path.removeFirst("localhost".count) }
    guard path.hasPrefix("/") else {
        throw Failure(code: "invalid_argument", message: "URI must be a file:// path")
    }
    let decoded = path.removingPercentEncoding ?? path
    return canonical(URL(fileURLWithPath: decoded))
}

private func canonical(_ url: URL) -> URL {
    url.resolvingSymlinksInPath().standardizedFileURL
}

private func contains(_ root: URL, _ url: URL) -> Bool {
    let rootPath = root.path
    let path = url.path
    return path == rootPath || path.hasPrefix(rootPath + "/")
}

private func isStorageRoot(_ url: URL) -> Bool {
    guard let current = try? roots() else { return false }
    return url.path == current.document.path || url.path == current.cache.path
}

private func sameOrInside(_ source: URL, _ destination: URL) -> Bool {
    let from = source.path
    let to = destination.path
    return to == from || to.hasPrefix(from + "/")
}

private func kind(of url: URL) -> String? {
    var isDirectory: ObjCBool = false
    if !FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) { return nil }
    return isDirectory.boolValue ? "directory" : "file"
}

private func isSingleSegment(_ name: String) -> Bool {
    !name.isEmpty && name != "." && name != ".." && !name.contains("/") && !name.contains("\\")
}

private func decodeBase64(_ value: String) throws -> Data {
    guard let data = Data(base64Encoded: value), data.base64EncodedString() == value else {
        throw Failure(code: "invalid_argument", message: "base64 is not valid")
    }
    return data
}

private func md5Hex(_ data: Data) -> String {
    Insecure.MD5.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

private func uriString(_ url: URL) -> String {
    var value = canonical(url).absoluteString
    if value.hasSuffix("/"), value != "file:///" { value.removeLast() }
    return value
}

private func requireUri(_ payload: [String: Any]) throws -> String {
    guard let uri = payload["uri"] as? String, !uri.isEmpty else {
        throw Failure(code: "invalid_argument", message: "uri must be a file:// path")
    }
    return uri
}

private func emptyInfo(_ uri: String) -> [String: Any] {
    [
        "exists": false,
        "uri": uri,
        "size": NSNull(),
        "modification_time": NSNull(),
        "creation_time": NSNull(),
        "md5": NSNull(),
    ]
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode file system"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode file system error"}"#
}
