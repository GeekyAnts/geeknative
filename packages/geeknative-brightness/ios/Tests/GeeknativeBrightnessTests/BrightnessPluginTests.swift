import XCTest
@testable import GeeknativeBrightness

final class BrightnessPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(BrightnessPlugin.invoke(method: "dim_screen", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("dim_screen") == true)
    }

    func testPermissionIsGrantedAndBrightnessIsAvailable() async throws {
        let permission = try await json(BrightnessPlugin.invoke(method: "get_permission", payloadJson: "{}"))
        XCTAssertEqual(permission["data"] as? String, "granted")
        let requested = try await json(BrightnessPlugin.invoke(method: "request_permission", payloadJson: "{}"))
        XCTAssertEqual(requested["data"] as? String, "granted")
        let available = try await json(BrightnessPlugin.invoke(method: "is_available", payloadJson: "{}"))
        XCTAssertEqual(available["data"] as? Bool, true)
    }

    func testGetBrightnessIsBetweenZeroAndOne() async throws {
        let body = try await json(BrightnessPlugin.invoke(method: "get_brightness", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let level = try XCTUnwrap(number(body["data"]))
        XCTAssertGreaterThanOrEqual(level, 0)
        XCTAssertLessThanOrEqual(level, 1)
    }

    func testSetBrightnessAcceptsALevelWithoutRequiringTheScreenToChange() async throws {
        let body = try await json(BrightnessPlugin.invoke(method: "set_brightness", payloadJson: #"{"brightness":0.4}"#))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertTrue(body["data"] is NSNull)
    }

    func testALevelOutsideZeroToOneIsRejected() async throws {
        let missing = try await json(BrightnessPlugin.invoke(method: "set_brightness", payloadJson: "{}"))
        XCTAssertEqual(missing["code"] as? String, "invalid_argument")
        let high = try await json(BrightnessPlugin.invoke(method: "set_brightness", payloadJson: #"{"brightness":1.5}"#))
        XCTAssertEqual(high["code"] as? String, "invalid_argument")
    }

    func testSystemBrightnessIsAndroidOnly() async throws {
        let reads = ["get_system_brightness", "get_system_brightness_mode", "is_using_system_brightness", "restore_system_brightness"]
        for method in reads {
            let body = try await json(BrightnessPlugin.invoke(method: method, payloadJson: "{}"))
            XCTAssertEqual(body["code"] as? String, "brightness_unavailable", method)
            XCTAssertEqual(body["message"] as? String, "System brightness is Android only", method)
        }

        let badLevel = try await json(BrightnessPlugin.invoke(method: "set_system_brightness", payloadJson: #"{"brightness":2}"#))
        XCTAssertEqual(badLevel["code"] as? String, "invalid_argument")
        let level = try await json(BrightnessPlugin.invoke(method: "set_system_brightness", payloadJson: #"{"brightness":0.4}"#))
        XCTAssertEqual(level["code"] as? String, "brightness_unavailable")
        XCTAssertEqual(level["message"] as? String, "System brightness is Android only")

        let badMode = try await json(BrightnessPlugin.invoke(method: "set_system_brightness_mode", payloadJson: #"{"mode":"dim"}"#))
        XCTAssertEqual(badMode["code"] as? String, "invalid_argument")
        let mode = try await json(BrightnessPlugin.invoke(method: "set_system_brightness_mode", payloadJson: #"{"mode":"manual"}"#))
        XCTAssertEqual(mode["code"] as? String, "brightness_unavailable")
        XCTAssertEqual(mode["message"] as? String, "System brightness is Android only")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }
}
