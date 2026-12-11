import XCTest
@testable import GeeknativeScreenOrientation

final class ScreenOrientationPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(ScreenOrientationPlugin.invoke(method: "spin", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("spin") == true)
    }

    func testLockPortraitUpThenUnlockRestoresDefault() async throws {
        let locked = try await json(ScreenOrientationPlugin.invoke(method: "lock", payloadJson: #"{"lock":"portrait_up"}"#))
        XCTAssertEqual(locked["ok"] as? Bool, true)
        let current = try await json(ScreenOrientationPlugin.invoke(method: "get_orientation_lock", payloadJson: "{}"))
        XCTAssertEqual(current["data"] as? String, "portrait_up")

        let unlocked = try await json(ScreenOrientationPlugin.invoke(method: "unlock", payloadJson: "{}"))
        XCTAssertEqual(unlocked["ok"] as? Bool, true)
        let restored = try await json(ScreenOrientationPlugin.invoke(method: "get_orientation_lock", payloadJson: "{}"))
        XCTAssertEqual(restored["data"] as? String, "default")
    }

    func testOtherAndUnknownCannotBeApplied() async throws {
        for payload in [#"{"lock":"other"}"#, #"{"lock":"unknown"}"#, "{}", #"{"lock":"sideways"}"#] {
            let body = try await json(ScreenOrientationPlugin.invoke(method: "lock", payloadJson: payload))
            XCTAssertEqual(body["code"] as? String, "invalid_argument", payload)
        }
    }

    func testPortraitUpIsSupportedAndUnknownIsNot() async throws {
        let portrait = try await json(ScreenOrientationPlugin.invoke(method: "supports_orientation_lock", payloadJson: #"{"lock":"portrait_up"}"#))
        XCTAssertEqual(portrait["data"] as? Bool, true)
        let unknown = try await json(ScreenOrientationPlugin.invoke(method: "supports_orientation_lock", payloadJson: #"{"lock":"unknown"}"#))
        XCTAssertEqual(unknown["data"] as? Bool, false)
        let missing = try await json(ScreenOrientationPlugin.invoke(method: "supports_orientation_lock", payloadJson: "{}"))
        XCTAssertEqual(missing["code"] as? String, "invalid_argument")
    }

    func testGetOrientationReturnsAKnownName() async throws {
        let body = try await json(ScreenOrientationPlugin.invoke(method: "get_orientation", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let names = ["unknown", "portrait_up", "portrait_down", "landscape_left", "landscape_right"]
        XCTAssertTrue(names.contains(body["data"] as? String ?? ""))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
