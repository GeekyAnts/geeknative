import XCTest
@testable import GeeknativeHaptic

final class HapticPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(HapticPlugin.invoke(method: "buzz", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("buzz") == true)
    }

    func testImpactAcceptsEachStyle() async throws {
        for style in ["light", "medium", "heavy"] {
            let body = try await json(HapticPlugin.invoke(method: "impact", payloadJson: #"{"style":"\#(style)"}"#))
            XCTAssertEqual(body["ok"] as? Bool, true, style)
            XCTAssertTrue(body["data"] is NSNull)
        }
    }

    func testImpactRejectsAnUnknownStyle() async throws {
        let body = try await json(HapticPlugin.invoke(method: "impact", payloadJson: #"{"style":"soft"}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "impact style must be light, medium, or heavy")
    }

    func testNotificationAcceptsEachKind() async throws {
        for kind in ["success", "warning", "error"] {
            let body = try await json(HapticPlugin.invoke(method: "notification", payloadJson: #"{"kind":"\#(kind)"}"#))
            XCTAssertEqual(body["ok"] as? Bool, true, kind)
        }
    }

    func testNotificationRejectsAnUnknownKind() async throws {
        let body = try await json(HapticPlugin.invoke(method: "notification", payloadJson: #"{"kind":"info"}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "notification kind must be success, warning, or error")
    }

    func testAPayloadThatIsNotJsonIsRejected() async throws {
        let body = try await json(HapticPlugin.invoke(method: "impact", payloadJson: "nope"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
    }

    func testSelectionSucceeds() async throws {
        let body = try await json(HapticPlugin.invoke(method: "selection", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertTrue(body["data"] is NSNull)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
