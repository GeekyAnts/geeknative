import Security
import XCTest
@testable import GeeknativeSecureStore

final class SecureStorePluginTests: XCTestCase {
    override func setUp() {
        super.setUp()
        SecureStoreTesting.keychain = MemoryKeychain()
        SecureStoreTesting.hasFaceIdUsageDescription = { false }
    }

    override func tearDown() {
        SecureStoreTesting.keychain = SecurityKeychain()
        SecureStoreTesting.hasFaceIdUsageDescription = {
            Bundle.main.infoDictionary?["NSFaceIDUsageDescription"] is String
        }
        super.tearDown()
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await call("wipe", [:])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("wipe") == true)
    }

    func testBadPayloadIsAnErrorEnvelope() async throws {
        let body = try json(await SecureStorePlugin.invoke(method: "get_item", payloadJson: "{"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_argument")
    }

    func testSetGetAndDeleteRoundTrip() async throws {
        let service = "geeknative-secure-store-tests"
        let key = "token-\(UUID().uuidString)"
        let missing = try await call("get_item", ["key": key, "keychain_service": service])
        XCTAssertEqual(missing["ok"] as? Bool, true)
        XCTAssertTrue(missing["data"] is NSNull)

        let wrote = try await call("set_item", ["key": key, "value": "one", "keychain_service": service])
        XCTAssertEqual(wrote["ok"] as? Bool, true, wrote["message"] as? String ?? "")
        let read = try await call("get_item", ["key": key, "keychain_service": service])
        XCTAssertEqual(read["data"] as? String, "one")

        let replaced = try await call("set_item", ["key": key, "value": "two", "keychain_service": service])
        XCTAssertEqual(replaced["ok"] as? Bool, true, replaced["message"] as? String ?? "")
        let reread = try await call("get_item", ["key": key, "keychain_service": service])
        XCTAssertEqual(reread["data"] as? String, "two")

        let other = try await call("get_item", ["key": key, "keychain_service": service + "-other"])
        XCTAssertTrue(other["data"] is NSNull)

        let deleted = try await call("delete_item", ["key": key, "keychain_service": service])
        XCTAssertEqual(deleted["ok"] as? Bool, true)
        let gone = try await call("get_item", ["key": key, "keychain_service": service])
        XCTAssertTrue(gone["data"] is NSNull)
    }

    func testServicesDoNotShareAValue() async throws {
        let key = "shared-\(UUID().uuidString)"
        let first = "geeknative-secure-store-a"
        let second = "geeknative-secure-store-b"
        let wrote = try await call("set_item", ["key": key, "value": "alpha", "keychain_service": first])
        XCTAssertEqual(wrote["ok"] as? Bool, true, wrote["message"] as? String ?? "")
        let stored = try await call("get_item", ["key": key, "keychain_service": second])
        XCTAssertTrue(stored["data"] is NSNull)
        let original = try await call("get_item", ["key": key, "keychain_service": first])
        XCTAssertEqual(original["data"] as? String, "alpha")
        _ = try await call("delete_item", ["key": key, "keychain_service": first])
    }

    func testRequireAuthenticationWithoutAUsageStringFails() async throws {
        let body = try await call("set_item", [
            "key": "biometric",
            "value": "secret",
            "keychain_service": "geeknative-secure-store-tests",
            "require_authentication": true,
        ])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "missing_usage_description")
    }

    func testBiometricAvailabilityIsABool() async throws {
        let body = try await call("can_use_biometric_authentication", [:])
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertNotNil(body["data"] as? Bool)
        let available = try await call("is_available", [:])
        XCTAssertEqual(available["data"] as? Bool, true)
    }

    private func call(_ method: String, _ payload: [String: Any]) async throws -> [String: Any] {
        let data = try JSONSerialization.data(withJSONObject: payload)
        let raw = try XCTUnwrap(String(data: data, encoding: .utf8))
        return try json(await SecureStorePlugin.invoke(method: method, payloadJson: raw))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}

private final class MemoryKeychain: KeychainStore {
    private var items: [[String: Any]] = []

    func add(_ query: [String: Any]) -> OSStatus {
        if index(matching: query) != nil { return errSecDuplicateItem }
        items.append(query)
        return errSecSuccess
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        guard let found = index(matching: query) else { return errSecItemNotFound }
        for (key, value) in attributes {
            items[found][key] = value
        }
        return errSecSuccess
    }

    func copyMatching(_ query: [String: Any]) -> (OSStatus, Data?) {
        guard let found = index(matching: query) else { return (errSecItemNotFound, nil) }
        return (errSecSuccess, items[found][kSecValueData as String] as? Data)
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        guard let found = index(matching: query) else { return errSecItemNotFound }
        items.remove(at: found)
        return errSecSuccess
    }

    private func index(matching query: [String: Any]) -> Int? {
        items.firstIndex { item in
            matches(item[kSecAttrService as String], query[kSecAttrService as String])
                && matches(item[kSecAttrAccount as String], query[kSecAttrAccount as String])
                && matches(item[kSecAttrAccessGroup as String], query[kSecAttrAccessGroup as String])
        }
    }

    private func matches(_ stored: Any?, _ wanted: Any?) -> Bool {
        switch (stored, wanted) {
        case (nil, nil):
            return true
        case let (left as String, right as String):
            return left == right
        case let (left as Data, right as Data):
            return left == right
        default:
            return false
        }
    }
}
