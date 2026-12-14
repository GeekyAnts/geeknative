import XCTest
@testable import GeeknativeCrypto

final class CryptoPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(CryptoPlugin.invoke(method: "paste", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("paste") == true)
    }

    func testDigestStringOfHello() async throws {
        let body = try await json(CryptoPlugin.invoke(
            method: "digest_string",
            payloadJson: #"{"algorithm":"sha256","data":"hello","encoding":"hex"}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertEqual(
            body["data"] as? String,
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        )
    }

    func testRandomUuidAndAesRoundTrip() async throws {
        let uuid = try await json(CryptoPlugin.invoke(method: "random_uuid", payloadJson: "{}"))
        let text = try XCTUnwrap(uuid["data"] as? String)
        XCTAssertNotNil(text.range(
            of: #"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"#,
            options: .regularExpression
        ))

        let key = try await json(CryptoPlugin.invoke(method: "generate_key", payloadJson: #"{"size":256}"#))
        let keyData = try XCTUnwrap(try JSONSerialization.data(withJSONObject: ["plaintext": [104, 101, 108, 108, 111], "key": key["data"] as Any]))
        let encrypted = try await json(CryptoPlugin.invoke(
            method: "aes_encrypt",
            payloadJson: String(decoding: keyData, as: UTF8.self)
        ))
        XCTAssertEqual(encrypted["ok"] as? Bool, true)
        let sealed = try XCTUnwrap(encrypted["data"] as? [String: Any])
        XCTAssertEqual((sealed["tag"] as? [Any])?.count, 16)
        let decryptPayload = try JSONSerialization.data(withJSONObject: [
            "sealed": sealed,
            "key": key["data"] as Any,
            "output": "bytes",
        ])
        let decrypted = try await json(CryptoPlugin.invoke(
            method: "aes_decrypt",
            payloadJson: String(decoding: decryptPayload, as: UTF8.self)
        ))
        XCTAssertEqual(decrypted["data"] as? [Int], [104, 101, 108, 108, 111])
    }

    func testAShortNonceIsRejected() async throws {
        let key = try await json(CryptoPlugin.invoke(method: "generate_key", payloadJson: #"{"size":128}"#))
        let payload = try JSONSerialization.data(withJSONObject: [
            "plaintext": [1],
            "key": key["data"] as Any,
            "nonce": ["length": 8],
        ])
        let body = try await json(CryptoPlugin.invoke(
            method: "aes_encrypt",
            payloadJson: String(decoding: payload, as: UTF8.self)
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "nonce_generation_failed")
    }

    private func json(_ text: String) async throws -> [String: Any] {
        let data = Data(text.utf8)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
