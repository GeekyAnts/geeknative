import CommonCrypto
import CryptoKit
import Foundation
import Security

/// Host plugin for `geeknative_crypto`. One `invoke` entry, same JSON envelope as a native module.
public enum CryptoPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "digest":
            return digest(payloadJson, asString: false)
        case "digest_string":
            return digest(payloadJson, asString: true)
        case "get_random_bytes":
            return randomBytes(payloadJson)
        case "get_random_bytes_async":
            return randomBytes(payloadJson)
        case "get_random_values":
            return randomValues(payloadJson)
        case "random_uuid":
            return uuid()
        case "generate_key":
            return generateKey(payloadJson)
        case "import_key":
            return importKey(payloadJson)
        case "key_bytes":
            return keyBytes(payloadJson)
        case "key_encoded":
            return keyEncoded(payloadJson)
        case "aes_encrypt":
            return aesEncrypt(payloadJson)
        case "aes_decrypt":
            return aesDecrypt(payloadJson)
        case "sealed_from_combined":
            return sealedFromCombined(payloadJson)
        case "sealed_from_parts":
            return sealedFromParts(payloadJson)
        case "sealed_ciphertext":
            return sealedCiphertext(payloadJson)
        case "sealed_combined":
            return sealedEncode(payloadJson, part: "combined")
        case "sealed_iv":
            return sealedEncode(payloadJson, part: "iv")
        case "sealed_tag":
            return sealedEncode(payloadJson, part: "tag")
        default:
            return envelope(error: "method_not_found", message: "Unknown crypto method '\(method)'")
        }
    }
}

private let tagLengths: Set<Int> = [4, 8, 12, 13, 14, 15, 16]

private func digest(_ payloadJson: String, asString: Bool) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let algorithm = payload["algorithm"] as? String else {
        return envelope(error: "invalid_argument", message: "algorithm must be sha1, sha256, sha384, sha512, md5, md2, or md4")
    }
    let bytes: Data
    var encoding = "hex"
    if asString {
        guard let text = payload["data"] as? String else {
            return envelope(error: "invalid_argument", message: "data must be a string")
        }
        encoding = stringField(payload, "encoding") ?? "hex"
        guard encoding == "hex" || encoding == "base64" else {
            return envelope(error: "invalid_argument", message: "encoding must be hex or base64")
        }
        bytes = Data(text.utf8)
    } else {
        guard let data = binary(payload["data"]) else {
            return envelope(error: "invalid_argument", message: "data must be bytes or base64")
        }
        bytes = data
    }
    guard let hash = hashBytes(algorithm, bytes) else {
        return envelope(error: "invalid_argument", message: "algorithm must be sha1, sha256, sha384, sha512, md5, md2, or md4")
    }
    if asString {
        return envelope(data: encoding == "base64" ? hash.base64EncodedString() : hex(hash))
    }
    return envelope(data: bytesJSON(hash))
}

private func randomBytes(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let count = flooredCount(payload["byte_count"]) else {
        return envelope(error: "invalid_argument", message: "byte_count must be a number from 0 to 1024")
    }
    guard let bytes = secureRandom(count) else {
        return envelope(error: "unavailable", message: "A secure random source is not available")
    }
    return envelope(data: bytesJSON(bytes))
}

private func randomValues(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let kind = payload["kind"] as? String, let width = kindWidth(kind) else {
        return envelope(error: "invalid_argument", message: "kind must be an integer typed array")
    }
    guard let number = payload["length"] as? NSNumber, number.doubleValue.isFinite, number.doubleValue >= 0 else {
        return envelope(error: "invalid_argument", message: "length must be a non-negative integer")
    }
    let length = Int(number.doubleValue.rounded(.down))
    if length > 65536 / width {
        return envelope(error: "invalid_argument", message: "length exceeds 65536 bytes")
    }
    guard let raw = secureRandom(length * width) else {
        return envelope(error: "unavailable", message: "A secure random source is not available")
    }
    return envelope(data: [
        "kind": kind,
        "values": integers(kind: kind, bytes: raw),
    ])
}

private func uuid() -> String {
    envelope(data: UUID().uuidString.lowercased())
}

private func generateKey(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    let size = (payload["size"] as? NSNumber)?.intValue ?? 256
    guard size == 128 || size == 192 || size == 256 else {
        return envelope(error: "invalid_argument", message: "size must be 128, 192, or 256")
    }
    guard let bytes = secureRandom(size / 8) else {
        return envelope(error: "unavailable", message: "A secure random source is not available")
    }
    return envelope(data: ["size": size, "bytes": bytesJSON(bytes)])
}

private func importKey(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let bytes = keyMaterial(payload) else {
        return envelope(error: "invalid_argument", message: "key must be 16, 24, or 32 bytes")
    }
    return envelope(data: ["size": bytes.count * 8, "bytes": bytesJSON(bytes)])
}

private func keyBytes(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let key = readKey(payload["key"]) else {
        return envelope(error: "invalid_argument", message: "key bytes must match size")
    }
    return envelope(data: bytesJSON(key))
}

private func keyEncoded(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let key = readKey(payload["key"]) else {
        return envelope(error: "invalid_argument", message: "key bytes must match size")
    }
    guard let encoding = payload["encoding"] as? String, encoding == "hex" || encoding == "base64" else {
        return envelope(error: "invalid_argument", message: "encoding must be hex or base64")
    }
    return envelope(data: encoding == "base64" ? key.base64EncodedString() : hex(key))
}

private func aesEncrypt(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let keyBytes = readKey(payload["key"]) else {
        return envelope(error: "invalid_argument", message: "key must be 16, 24, or 32 bytes")
    }
    if let tagLength = payload["tag_length"] as? NSNumber, !tagLengths.contains(tagLength.intValue) {
        return envelope(error: "invalid_argument", message: "tag_length must be 4, 8, 12, 13, 14, 15, or 16")
    }
    guard let plaintext = binary(payload["plaintext"]) else {
        return envelope(error: "invalid_argument", message: "plaintext must be bytes or base64")
    }
    let iv: Data
    switch nonceData(payload["nonce"]) {
    case .ok(let data):
        iv = data
    case .fail(let message):
        return message
    }
    let extra: Data?
    switch optionalBinary(payload["additional_data"], name: "additional_data") {
    case .ok(let data):
        extra = data
    case .fail(let message):
        return message
    }
    let key = SymmetricKey(data: keyBytes)
    do {
        let nonce = try AES.GCM.Nonce(data: iv)
        let box: AES.GCM.SealedBox
        if let extra {
            box = try AES.GCM.seal(plaintext, using: key, nonce: nonce, authenticating: extra)
        } else {
            box = try AES.GCM.seal(plaintext, using: key, nonce: nonce)
        }
        return envelope(data: sealedJSON(iv: Data(box.nonce), ciphertext: box.ciphertext, tag: box.tag))
    } catch {
        return envelope(error: "encryption_failed", message: "AES-GCM encryption failed")
    }
}

private func aesDecrypt(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let keyBytes = readKey(payload["key"]) else {
        return envelope(error: "invalid_argument", message: "key must be 16, 24, or 32 bytes")
    }
    guard let sealed = readSealed(payload["sealed"]) else {
        return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
    }
    let output = stringField(payload, "output") ?? "bytes"
    guard output == "bytes" || output == "base64" else {
        return envelope(error: "invalid_argument", message: "output must be bytes or base64")
    }
    let extra: Data?
    switch optionalBinary(payload["additional_data"], name: "additional_data") {
    case .ok(let data):
        extra = data
    case .fail(let message):
        return message
    }
    guard sealed.iv.count == 12, sealed.tag.count == 16 else {
        return envelope(error: "decryption_failed", message: "AES-GCM authentication failed")
    }
    do {
        let key = SymmetricKey(data: keyBytes)
        let nonce = try AES.GCM.Nonce(data: sealed.iv)
        let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: sealed.ciphertext, tag: sealed.tag)
        let plain: Data
        if let extra {
            plain = try AES.GCM.open(box, using: key, authenticating: extra)
        } else {
            plain = try AES.GCM.open(box, using: key)
        }
        return envelope(data: output == "base64" ? plain.base64EncodedString() : bytesJSON(plain))
    } catch {
        return envelope(error: "decryption_failed", message: "AES-GCM authentication failed")
    }
}

private func sealedFromCombined(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let combined = binary(payload["combined"]) else {
        return envelope(error: "invalid_argument", message: "combined must be bytes or base64")
    }
    let ivLength = (payload["iv_length"] as? NSNumber)?.intValue ?? 12
    let tagLength = (payload["tag_length"] as? NSNumber)?.intValue ?? 16
    guard ivLength >= 1, tagLengths.contains(tagLength), ivLength + tagLength <= combined.count else {
        return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
    }
    let iv = combined.prefix(ivLength)
    let tag = combined.suffix(tagLength)
    let ciphertext = combined.dropFirst(ivLength).dropLast(tagLength)
    return envelope(data: sealedJSON(iv: Data(iv), ciphertext: Data(ciphertext), tag: Data(tag)))
}

private func sealedFromParts(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let iv = binary(payload["iv"]), iv.count >= 1 else {
        return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
    }
    if payload["ciphertext_with_tag"] != nil {
        let tagLength = (payload["tag_length"] as? NSNumber)?.intValue ?? 16
        guard let body = binary(payload["ciphertext_with_tag"]), tagLengths.contains(tagLength), body.count >= tagLength else {
            return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
        }
        return envelope(data: sealedJSON(
            iv: iv,
            ciphertext: Data(body.prefix(body.count - tagLength)),
            tag: Data(body.suffix(tagLength))
        ))
    }
    guard let ciphertext = binary(payload["ciphertext"]),
          let tag = binary(payload["tag"]),
          tagLengths.contains(tag.count) else {
        return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
    }
    return envelope(data: sealedJSON(iv: iv, ciphertext: ciphertext, tag: tag))
}

private func sealedCiphertext(_ payloadJson: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let sealed = readSealed(payload["sealed"]) else {
        return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
    }
    let encoding = stringField(payload, "encoding") ?? "bytes"
    guard encoding == "bytes" || encoding == "base64" else {
        return envelope(error: "invalid_argument", message: "encoding must be bytes or base64")
    }
    var bytes = sealed.ciphertext
    if boolField(payload, "include_tag") { bytes.append(sealed.tag) }
    return envelope(data: encoding == "base64" ? bytes.base64EncodedString() : bytesJSON(bytes))
}

private func sealedEncode(_ payloadJson: String, part: String) -> String {
    guard let payload = object(payloadJson) else { return badPayload() }
    guard let sealed = readSealed(payload["sealed"]) else {
        return envelope(error: "invalid_sealed_data", message: "sealed data is shorter than the iv and the tag")
    }
    let encoding = stringField(payload, "encoding") ?? "bytes"
    guard encoding == "bytes" || encoding == "base64" else {
        return envelope(error: "invalid_argument", message: "encoding must be bytes or base64")
    }
    let bytes: Data
    switch part {
    case "iv":
        bytes = sealed.iv
    case "tag":
        bytes = sealed.tag
    default:
        bytes = sealed.iv + sealed.ciphertext + sealed.tag
    }
    return envelope(data: encoding == "base64" ? bytes.base64EncodedString() : bytesJSON(bytes))
}

private enum Parsed<T> {
    case ok(T)
    case fail(String)
}

private func nonceData(_ value: Any?) -> Parsed<Data> {
    guard let value else {
        guard let bytes = secureRandom(12) else {
            return .fail(envelope(error: "unavailable", message: "A secure random source is not available"))
        }
        return .ok(bytes)
    }
    guard let object = value as? [String: Any] else {
        return .fail(envelope(error: "invalid_argument", message: "nonce must be a length or bytes"))
    }
    if object["length"] != nil {
        guard let number = object["length"] as? NSNumber, number.doubleValue.isFinite else {
            return .fail(envelope(error: "nonce_generation_failed", message: "nonce length must be positive"))
        }
        let length = Int(number.doubleValue.rounded(.down))
        if length < 1 {
            return .fail(envelope(error: "nonce_generation_failed", message: "nonce length must be positive"))
        }
        if length != 12 {
            return .fail(envelope(error: "nonce_generation_failed", message: "nonce length must be 12 bytes on iOS"))
        }
        guard let bytes = secureRandom(12) else {
            return .fail(envelope(error: "unavailable", message: "A secure random source is not available"))
        }
        return .ok(bytes)
    }
    if object["bytes"] != nil {
        guard let bytes = binary(object["bytes"]) else {
            return .fail(envelope(error: "invalid_argument", message: "nonce bytes must be bytes or base64"))
        }
        if bytes.count != 12 {
            return .fail(envelope(error: "nonce_generation_failed", message: "nonce length must be 12 bytes on iOS"))
        }
        return .ok(bytes)
    }
    return .fail(envelope(error: "invalid_argument", message: "nonce must be a length or bytes"))
}

private func optionalBinary(_ value: Any?, name: String) -> Parsed<Data?> {
    guard let value else { return .ok(nil) }
    guard let bytes = binary(value) else {
        return .fail(envelope(error: "invalid_argument", message: "\(name) must be bytes or base64"))
    }
    return .ok(bytes)
}

private func hashBytes(_ algorithm: String, _ data: Data) -> Data? {
    if data.count > Int(UInt32.max) { return nil }
    let length = CC_LONG(data.count)
    switch algorithm {
    case "sha1":
        var digest = [UInt8](repeating: 0, count: Int(CC_SHA1_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_SHA1($0.baseAddress, length, &digest) }
        return Data(digest)
    case "sha256":
        var digest = [UInt8](repeating: 0, count: Int(CC_SHA256_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_SHA256($0.baseAddress, length, &digest) }
        return Data(digest)
    case "sha384":
        var digest = [UInt8](repeating: 0, count: Int(CC_SHA384_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_SHA384($0.baseAddress, length, &digest) }
        return Data(digest)
    case "sha512":
        var digest = [UInt8](repeating: 0, count: Int(CC_SHA512_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_SHA512($0.baseAddress, length, &digest) }
        return Data(digest)
    case "md5":
        var digest = [UInt8](repeating: 0, count: Int(CC_MD5_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_MD5($0.baseAddress, length, &digest) }
        return Data(digest)
    case "md2":
        var digest = [UInt8](repeating: 0, count: Int(CC_MD2_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_MD2($0.baseAddress, length, &digest) }
        return Data(digest)
    case "md4":
        var digest = [UInt8](repeating: 0, count: Int(CC_MD4_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_MD4($0.baseAddress, length, &digest) }
        return Data(digest)
    default:
        return nil
    }
}

private func secureRandom(_ count: Int) -> Data? {
    if count == 0 { return Data() }
    var data = Data(count: count)
    let status = data.withUnsafeMutableBytes { buffer in
        SecRandomCopyBytes(kSecRandomDefault, count, buffer.baseAddress!)
    }
    return status == errSecSuccess ? data : nil
}

private func kindWidth(_ kind: String) -> Int? {
    switch kind {
    case "int8", "uint8", "uint8_clamped":
        return 1
    case "int16", "uint16":
        return 2
    case "int32", "uint32":
        return 4
    default:
        return nil
    }
}

private func integers(kind: String, bytes: Data) -> [Int] {
    let width = kindWidth(kind) ?? 1
    let signed = kind == "int8" || kind == "int16" || kind == "int32"
    var values: [Int] = []
    var offset = 0
    while offset + width <= bytes.count {
        var unsigned: UInt64 = 0
        for shift in 0..<width {
            unsigned |= UInt64(bytes[offset + shift]) << (8 * shift)
        }
        if signed {
            let bits = width * 8
            let sign = UInt64(1) << (bits - 1)
            if unsigned & sign != 0 {
                let mask = bits == 64 ? UInt64.max : (UInt64(1) << bits) - 1
                values.append(Int(Int64(bitPattern: unsigned | ~mask)))
            } else {
                values.append(Int(unsigned))
            }
        } else {
            values.append(Int(unsigned))
        }
        offset += width
    }
    return values
}

private struct Parts {
    var iv: Data
    var ciphertext: Data
    var tag: Data
}

private func readSealed(_ value: Any?) -> Parts? {
    guard let object = value as? [String: Any],
          let iv = binary(object["iv"]),
          let ciphertext = binary(object["ciphertext"]),
          let tag = binary(object["tag"]),
          iv.count >= 1,
          tagLengths.contains(tag.count) else { return nil }
    return Parts(iv: iv, ciphertext: ciphertext, tag: tag)
}

private func readKey(_ value: Any?) -> Data? {
    guard let object = value as? [String: Any], let bytes = binary(object["bytes"]) else { return nil }
    guard bytes.count == 16 || bytes.count == 24 || bytes.count == 32 else { return nil }
    if let size = object["size"] as? NSNumber, size.intValue != bytes.count * 8 { return nil }
    return bytes
}

private func keyMaterial(_ payload: [String: Any]) -> Data? {
    if payload["bytes"] != nil {
        guard let bytes = binary(payload["bytes"]) else { return nil }
        return validKey(bytes)
    }
    guard let encoded = payload["encoded"] as? String, let encoding = payload["encoding"] as? String else { return nil }
    let bytes: Data?
    if encoding == "hex" {
        bytes = decodeHex(encoded)
    } else if encoding == "base64" {
        bytes = decodeBase64(encoded)
    } else {
        return nil
    }
    guard let bytes else { return nil }
    return validKey(bytes)
}

private func validKey(_ bytes: Data) -> Data? {
    bytes.count == 16 || bytes.count == 24 || bytes.count == 32 ? bytes : nil
}

private func sealedJSON(iv: Data, ciphertext: Data, tag: Data) -> [String: Any] {
    [
        "iv": bytesJSON(iv),
        "ciphertext": bytesJSON(ciphertext),
        "tag": bytesJSON(tag),
        "iv_size": iv.count,
        "tag_size": tag.count,
        "combined_size": iv.count + ciphertext.count + tag.count,
    ]
}

private func bytesJSON(_ data: Data) -> [Int] {
    data.map { Int($0) }
}

private func hex(_ data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
}

private func decodeHex(_ text: String) -> Data? {
    guard text.count % 2 == 0 else { return nil }
    var data = Data()
    var index = text.startIndex
    while index < text.endIndex {
        let next = text.index(index, offsetBy: 2)
        guard let byte = UInt8(text[index..<next], radix: 16) else { return nil }
        data.append(byte)
        index = next
    }
    return data
}

private func decodeBase64(_ text: String) -> Data? {
    let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=")
    guard text.unicodeScalars.allSatisfy({ allowed.contains($0) }) else { return nil }
    if text.contains("=") && text.count % 4 != 0 { return nil }
    return Data(base64Encoded: text)
}

private func binary(_ value: Any?) -> Data? {
    if let array = value as? [Any] {
        var data = Data()
        for item in array {
            guard let number = item as? NSNumber else { return nil }
            let byte = number.intValue
            if byte < 0 || byte > 255 || number.doubleValue != Double(byte) { return nil }
            data.append(UInt8(byte))
        }
        return data
    }
    if let text = value as? String { return decodeBase64(text) }
    return nil
}

private func flooredCount(_ value: Any?) -> Int? {
    guard let number = value as? NSNumber, number.doubleValue.isFinite else { return nil }
    let count = Int(number.doubleValue.rounded(.down))
    if count < 0 || count > 1024 { return nil }
    return count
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

private func badPayload() -> String {
    envelope(error: "invalid_argument", message: "crypto payload is not JSON")
}

private func envelope(data: Any) -> String {
    let body: [String: Any] = ["ok": true, "data": data]
    guard let encoded = try? JSONSerialization.data(withJSONObject: body),
          let text = String(data: encoded, encoding: .utf8) else {
        return #"{"ok":false,"code":"internal","message":"Could not encode crypto result"}"#
    }
    return text
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    guard let encoded = try? JSONSerialization.data(withJSONObject: body),
          let text = String(data: encoded, encoding: .utf8) else {
        return #"{"ok":false,"code":"internal","message":"Could not encode crypto error"}"#
    }
    return text
}
