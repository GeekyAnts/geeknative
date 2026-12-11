import Foundation
import LocalAuthentication
import Security

/// Host plugin for `geeknative_secure_store`. One `invoke` entry, same JSON envelope as a native module.
/// Values live in the keychain as generic passwords. The default service is `app`.
public enum SecureStorePlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "is_available":
            return envelope(ok: true)
        case "can_use_biometric_authentication":
            return envelope(ok: canUseBiometricAuthentication())
        case "set_item", "get_item", "delete_item":
            guard let payload = objectPayload(payloadJson) else {
                return envelope(error: "invalid_argument", message: "Payload is not a JSON object")
            }
            do {
                switch method {
                case "set_item":
                    try write(payload)
                    return envelope(ok: nil as String?)
                case "get_item":
                    return envelope(ok: try read(payload))
                default:
                    try remove(payload)
                    return envelope(ok: nil as String?)
                }
            } catch let failure as StoreFailure {
                return envelope(error: failure.code, message: failure.message)
            } catch {
                return envelope(error: "keychain", message: error.localizedDescription)
            }
        default:
            return envelope(error: "method_not_found", message: "Unknown secure_store method '\(method)'")
        }
    }
}

private struct StoreFailure: Error {
    var code: String
    var message: String
}

private struct StoreOptions {
    var service: String
    var accessible: CFString
    var requireAuthentication: Bool
    var authenticationPrompt: String?
    var accessGroup: String?
}

private func write(_ payload: [String: Any]) throws {
    let key = try itemKey(payload)
    guard let value = payload["value"] as? String else {
        throw StoreFailure(code: "invalid_argument", message: "Value must be a string")
    }
    let options = try options(from: payload)
    var query = baseQuery(key: key, service: options.service, requireAuthentication: options.requireAuthentication, accessGroup: options.accessGroup)
    guard let valueData = value.data(using: .utf8) else {
        throw StoreFailure(code: "invalid_value", message: "Value is not UTF-8")
    }
    query[kSecValueData as String] = valueData
    if options.requireAuthentication {
        guard SecureStoreTesting.hasFaceIdUsageDescription() else {
            throw StoreFailure(
                code: "missing_usage_description",
                message: "NSFaceIDUsageDescription is missing from Info.plist"
            )
        }
        var cfError: Unmanaged<CFError>?
        guard let control = SecAccessControlCreateWithFlags(
            kCFAllocatorDefault,
            options.accessible,
            .biometryCurrentSet,
            &cfError
        ) else {
            let status = cfError.map { CFErrorGetCode($0.takeRetainedValue()) } ?? CFIndex(errSecParam)
            throw StoreFailure(code: "keychain", message: "Keychain error \(status)")
        }
        query[kSecAttrAccessControl as String] = control
    } else {
        query[kSecAttrAccessible as String] = options.accessible
    }

    let status = SecureStoreTesting.keychain.add(query)
    switch status {
    case errSecSuccess:
        _ = SecureStoreTesting.keychain.delete(baseQuery(key: key, service: options.service, requireAuthentication: nil, accessGroup: options.accessGroup))
        _ = SecureStoreTesting.keychain.delete(baseQuery(
            key: key,
            service: options.service,
            requireAuthentication: !options.requireAuthentication,
            accessGroup: options.accessGroup
        ))
    case errSecDuplicateItem:
        try update(valueData: valueData, key: key, options: options)
    default:
        throw StoreFailure(code: "keychain", message: "Keychain error \(status)")
    }
}

private func update(valueData: Data, key: String, options: StoreOptions) throws {
    var query = baseQuery(
        key: key,
        service: options.service,
        requireAuthentication: options.requireAuthentication,
        accessGroup: options.accessGroup
    )
    if let prompt = options.authenticationPrompt {
        query[kSecUseOperationPrompt as String] = prompt
    }
    let status = SecureStoreTesting.keychain.update(query, attributes: [kSecValueData as String: valueData])
    guard status == errSecSuccess else {
        throw StoreFailure(code: "keychain", message: "Keychain error \(status)")
    }
}

private func read(_ payload: [String: Any]) throws -> String? {
    let key = try itemKey(payload)
    let options = try options(from: payload)
    for authentication in [false, true, nil] as [Bool?] {
        if let data = try search(key: key, options: options, requireAuthentication: authentication) {
            return String(data: data, encoding: .utf8)
        }
    }
    return nil
}

private func search(key: String, options: StoreOptions, requireAuthentication: Bool?) throws -> Data? {
    var query = baseQuery(
        key: key,
        service: options.service,
        requireAuthentication: requireAuthentication,
        accessGroup: options.accessGroup
    )
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    query[kSecReturnData as String] = kCFBooleanTrue
    if let prompt = options.authenticationPrompt {
        query[kSecUseOperationPrompt as String] = prompt
    }
    let (status, item) = SecureStoreTesting.keychain.copyMatching(query)
    switch status {
    case errSecSuccess:
        return item
    case errSecItemNotFound:
        return nil
    default:
        throw StoreFailure(code: "keychain", message: "Keychain error \(status)")
    }
}

private func remove(_ payload: [String: Any]) throws {
    let key = try itemKey(payload)
    let options = try options(from: payload)
    for authentication in [false, true, nil] as [Bool?] {
        _ = SecureStoreTesting.keychain.delete(baseQuery(
            key: key,
            service: options.service,
            requireAuthentication: authentication,
            accessGroup: options.accessGroup
        ))
    }
}

protocol KeychainStore: AnyObject {
    func add(_ query: [String: Any]) -> OSStatus
    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus
    func copyMatching(_ query: [String: Any]) -> (OSStatus, Data?)
    func delete(_ query: [String: Any]) -> OSStatus
}

final class SecurityKeychain: KeychainStore {
    func add(_ query: [String: Any]) -> OSStatus {
        SecItemAdd(query as CFDictionary, nil)
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }

    func copyMatching(_ query: [String: Any]) -> (OSStatus, Data?) {
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        return (status, item as? Data)
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        SecItemDelete(query as CFDictionary)
    }
}

enum SecureStoreTesting {
    static var keychain: KeychainStore = SecurityKeychain()
    static var hasFaceIdUsageDescription: () -> Bool = {
        Bundle.main.infoDictionary?["NSFaceIDUsageDescription"] is String
    }
}

private func baseQuery(key: String, service: String, requireAuthentication: Bool?, accessGroup: String?) -> [String: Any] {
    var resolved = service
    if let requireAuthentication {
        resolved += requireAuthentication ? ":auth" : ":no-auth"
    }
    let encoded = Data(key.utf8)
    var query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: resolved,
        kSecAttrGeneric as String: encoded,
        kSecAttrAccount as String: encoded,
    ]
    if let accessGroup, !accessGroup.isEmpty {
        query[kSecAttrAccessGroup as String] = accessGroup
    }
    return query
}

private func itemKey(_ payload: [String: Any]) throws -> String {
    guard let key = payload["key"] as? String, !key.isEmpty else {
        throw StoreFailure(code: "invalid_argument", message: "Key must be a non-empty string")
    }
    return key
}

private func options(from payload: [String: Any]) throws -> StoreOptions {
    let service = (payload["keychain_service"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "app"
    let name = payload["keychain_accessible"] as? String ?? "when_unlocked"
    guard let accessible = accessibility(name) else {
        throw StoreFailure(code: "invalid_argument", message: "Unknown keychain accessibility '\(name)'")
    }
    return StoreOptions(
        service: service,
        accessible: accessible,
        requireAuthentication: payload["require_authentication"] as? Bool ?? false,
        authenticationPrompt: payload["authentication_prompt"] as? String,
        accessGroup: payload["access_group"] as? String
    )
}

private func accessibility(_ name: String) -> CFString? {
    switch name {
    case "after_first_unlock":
        return kSecAttrAccessibleAfterFirstUnlock
    case "after_first_unlock_this_device_only":
        return kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    case "always":
        return kSecAttrAccessibleAlways
    case "when_passcode_set_this_device_only":
        return kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly
    case "always_this_device_only":
        return kSecAttrAccessibleAlwaysThisDeviceOnly
    case "when_unlocked":
        return kSecAttrAccessibleWhenUnlocked
    case "when_unlocked_this_device_only":
        return kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    default:
        return nil
    }
}

private func canUseBiometricAuthentication() -> Bool {
    let context = LAContext()
    var error: NSError?
    let supported = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
    return error == nil && supported
}

private func objectPayload(_ payloadJson: String) -> [String: Any]? {
    if payloadJson.isEmpty { return [:] }
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) else {
        return nil
    }
    return object as? [String: Any]
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) }
        ?? #"{"ok":false,"code":"internal","message":"Could not encode secure store"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) }
        ?? #"{"ok":false,"code":"internal","message":"Could not encode secure store error"}"#
}
