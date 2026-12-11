import Foundation

/// Host plugin for `geeknative_blob`. One `invoke` entry, same JSON envelope as a native module.
public enum BlobPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await BlobHost.shared.invoke(method: method, payloadJson: payloadJson)
    }
}

private actor BlobHost {
    static let shared = BlobHost()
    private var blobs: [String: Entry] = [:]
    private var nextId = 1

    private struct Entry {
        var bytes: Data
        var mimeType: String
    }

    func invoke(method: String, payloadJson: String) -> String {
        guard method == "create" || method == "slice" || method == "text" || method == "bytes" || method == "release" else {
            return err("method_not_found", "Unknown blob method '\(method)'")
        }
        guard
            let data = payloadJson.data(using: .utf8),
            let parsed = try? JSONSerialization.jsonObject(with: data),
            let payload = parsed as? [String: Any]
        else {
            return err("invalid_payload", "Blob payload is not JSON")
        }
        if method == "create" { return create(payload) }
        guard let id = payload["id"] as? String else {
            return err("type_error", "Blob id must be a string")
        }
        guard let entry = blobs[id] else {
            return err("not_found", "Unknown blob '\(id)'")
        }
        if method == "release" {
            blobs.removeValue(forKey: id)
            return ok(nil)
        }
        if method == "text" {
            return ok(String(decoding: entry.bytes, as: UTF8.self))
        }
        if method == "bytes" {
            return ok(encodeBase64(entry.bytes))
        }
        return slice(entry.bytes, payload)
    }

    private func create(_ payload: [String: Any]) -> String {
        let partsValue = payload["parts"]
        if partsValue is NSNull { return err("type_error", "Blob parts must be an array") }
        if let partsValue, !(partsValue is [Any]) { return err("type_error", "Blob parts must be an array") }
        let endingsValue = payload["endings"]
        let endings = endingsValue == nil || endingsValue is NSNull ? "transparent" : endingsValue
        guard let endings = endings as? String, endings == "transparent" || endings == "native" else {
            return err(
                "type_error",
                "Provided '\(endingsValue.map { String(describing: $0) } ?? "")' endings value is not a valid enum value of EndingType, try 'native' or 'transparent'"
            )
        }
        let typeValue = payload["type"]
        let rawType = typeValue == nil || typeValue is NSNull ? "" : typeValue
        guard let rawType = rawType as? String else { return err("type_error", "Blob type must be a string") }
        var chunks: [Data] = []
        for part in (partsValue as? [Any]) ?? [] {
            switch partBytes(part, native: endings == "native") {
            case .error(let code, let message):
                return err(code, message)
            case .bytes(let bytes):
                chunks.append(bytes)
            }
        }
        return store(concat(chunks), normalizeType(rawType))
    }

    private func partBytes(_ part: Any, native: Bool) -> PartBuild {
        guard let record = part as? [String: Any] else {
            return .error("type_error", "Blob part must be text, base64, or a blob id")
        }
        let kinds = ["text", "base64", "blob"].filter { key in
            guard let value = record[key] else { return false }
            return !(value is NSNull)
        }
        guard kinds.count == 1 else { return .error("type_error", "Blob part must be text, base64, or a blob id") }
        switch kinds[0] {
        case "text":
            guard let text = record["text"] as? String else {
                return .error("type_error", "Blob part must be text, base64, or a blob id")
            }
            let normalized = native ? toNativeNewlines(text) : text
            return .bytes(Data(normalized.utf8))
        case "base64":
            guard let text = record["base64"] as? String else {
                return .error("type_error", "Blob part must be text, base64, or a blob id")
            }
            guard let decoded = decodeBase64(text) else { return .error("invalid_argument", "Blob part base64 is invalid") }
            return .bytes(decoded)
        default:
            guard let id = record["blob"] as? String else {
                return .error("type_error", "Blob part must be text, base64, or a blob id")
            }
            guard let nested = blobs[id] else { return .error("not_found", "Unknown blob '\(id)'") }
            return .bytes(nested.bytes)
        }
    }

    private func slice(_ bytes: Data, _ payload: [String: Any]) -> String {
        let start: Int64?
        switch optionalIndex(payload, "start") {
        case .error(let message): return err("type_error", message)
        case .value(let value): start = value
        }
        let end: Int64?
        switch optionalIndex(payload, "end") {
        case .error(let message): return err("type_error", message)
        case .value(let value): end = value
        }
        let typeValue = payload["type"]
        let rawType = typeValue == nil || typeValue is NSNull ? "" : typeValue
        guard let rawType = rawType as? String else { return err("type_error", "Blob type must be a string") }
        let size = Int64(bytes.count)
        let from = clampIndex(start, size: size, default: 0)
        let to = clampIndex(end, size: size, default: size)
        guard let fromInt = Int(exactly: from), let toInt = Int(exactly: to), fromInt >= 0, toInt >= 0 else {
            return err("invalid_argument", "Blob slice is out of range")
        }
        let sliced = toInt <= fromInt ? Data() : bytes.subdata(in: fromInt..<toInt)
        return store(sliced, normalizeType(rawType))
    }

    private func optionalIndex(_ payload: [String: Any], _ key: String) -> IndexRead {
        guard let value = payload[key], !(value is NSNull) else { return .value(nil) }
        if let number = value as? NSNumber, CFGetTypeID(number) == CFBooleanGetTypeID() {
            return .error("Blob slice \(key) must be an integer")
        }
        guard let number = value as? NSNumber else { return .error("Blob slice \(key) must be an integer") }
        return .value(number.int64Value)
    }

    private func clampIndex(_ value: Int64?, size: Int64, default defaultValue: Int64) -> Int64 {
        guard let raw = value else { return defaultValue }
        if raw < 0 {
            if raw == Int64.min || -raw >= size { return 0 }
            return size + raw
        }
        return min(raw, size)
    }

    private func normalizeType(_ type: String) -> String {
        var out = ""
        for scalar in type.unicodeScalars {
            let code = scalar.value
            if code < 0x20 || code > 0x7E { return "" }
            if code >= 65 && code <= 90 {
                out.unicodeScalars.append(UnicodeScalar(code + 32)!)
            } else {
                out.unicodeScalars.append(scalar)
            }
        }
        return out
    }

    private func toNativeNewlines(_ text: String) -> String {
        var out = ""
        var prevCr = false
        for scalar in text.unicodeScalars {
            if scalar.value == 13 {
                out.unicodeScalars.append(UnicodeScalar(10))
                prevCr = true
                continue
            }
            if !prevCr || scalar.value != 10 { out.unicodeScalars.append(scalar) }
            prevCr = false
        }
        return out
    }

    private func store(_ bytes: Data, _ mimeType: String) -> String {
        let id = String(nextId)
        nextId += 1
        blobs[id] = Entry(bytes: bytes, mimeType: mimeType)
        return ok(["id": id, "size": bytes.count, "mime_type": mimeType])
    }

    private func concat(_ chunks: [Data]) -> Data {
        var out = Data()
        for chunk in chunks { out.append(chunk) }
        return out
    }
}

private enum PartBuild {
    case bytes(Data)
    case error(String, String)
}

private enum IndexRead {
    case value(Int64?)
    case error(String)
}

private func encodeBase64(_ data: Data) -> String {
    data.base64EncodedString()
}

private func decodeBase64(_ text: String) -> Data? {
    guard text.count.isMultiple(of: 4) else { return nil }
    var padding = 0
    for char in text.reversed() {
        if char != "=" { break }
        padding += 1
    }
    guard padding <= 2, text.filter({ $0 == "=" }).count == padding else { return nil }
    let bytes = Array(text.utf8)
    var index = 0
    while index < bytes.count {
        let group = [bytes[index], bytes[index + 1], bytes[index + 2], bytes[index + 3]]
        if group[0] == 61 || group[1] == 61 || (group[2] == 61 && group[3] != 61) { return nil }
        if index + 4 < bytes.count && (group[2] == 61 || group[3] == 61) { return nil }
        if group.contains(where: { byte in byte != 61 && alphabetValue(byte) == nil }) { return nil }
        index += 4
    }
    return Data(base64Encoded: text)
}

private func alphabetValue(_ byte: UInt8) -> UInt8? {
    switch byte {
    case 65...90: return byte - 65
    case 97...122: return byte - 97 + 26
    case 48...57: return byte - 48 + 52
    case 43: return 62
    case 47: return 63
    default: return nil
    }
}

private func ok(_ value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode blob"}"#
}

private func err(_ code: String, _ message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode blob error"}"#
}
