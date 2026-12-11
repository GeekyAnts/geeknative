import XCTest
@testable import GeeknativeKeepAwake

final class KeepAwakePluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(KeepAwakePlugin.invoke(method: "sleep", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("sleep") == true)
    }

    func testKeepAwakeIsAvailable() async throws {
        let body = try await json(KeepAwakePlugin.invoke(method: "is_available", payloadJson: "{}"))
        XCTAssertEqual(body["data"] as? Bool, true)
    }

    func testTheScreenStaysAwakeUntilEveryTagIsReleased() async throws {
        let first = try await json(KeepAwakePlugin.invoke(method: "activate", payloadJson: "{}"))
        XCTAssertEqual(first["ok"] as? Bool, true)
        let second = try await json(KeepAwakePlugin.invoke(method: "activate", payloadJson: #"{"tag":"video"}"#))
        XCTAssertEqual(second["ok"] as? Bool, true)

        let one = try await json(KeepAwakePlugin.invoke(method: "deactivate", payloadJson: "{}"))
        XCTAssertEqual(one["ok"] as? Bool, true)
        let stillHeld = try await json(KeepAwakePlugin.invoke(method: "deactivate", payloadJson: #"{"tag":"video"}"#))
        XCTAssertEqual(stillHeld["ok"] as? Bool, true)
        let gone = try await json(KeepAwakePlugin.invoke(method: "deactivate", payloadJson: #"{"tag":"video"}"#))
        XCTAssertEqual(gone["code"] as? String, "tag_not_active")
    }

    func testReleasingAMissingTagFails() async throws {
        let body = try await json(KeepAwakePlugin.invoke(method: "deactivate", payloadJson: #"{"tag":"map"}"#))
        XCTAssertEqual(body["code"] as? String, "tag_not_active")
        XCTAssertTrue((body["message"] as? String)?.contains("map") == true)
    }

    func testAnEmptyTagIsRejected() async throws {
        for method in ["activate", "deactivate"] {
            let body = try await json(KeepAwakePlugin.invoke(method: method, payloadJson: #"{"tag":""}"#))
            XCTAssertEqual(body["code"] as? String, "invalid_argument", method)
        }
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
