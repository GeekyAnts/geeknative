import XCTest
@testable import GeeknativeSensors

final class SensorsPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(SensorsPlugin.invoke(method: "charge_now", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("charge_now") == true)
    }

    func testSimulatorAccelerometerIsUnavailable() async throws {
        let body = try await json(SensorsPlugin.invoke(method: "accelerometer_is_available", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        #if targetEnvironment(simulator)
        XCTAssertEqual(body["data"] as? Bool, false)
        let listen = try await json(SensorsPlugin.invoke(method: "accelerometer_add_listener", payloadJson: "{}"))
        XCTAssertEqual(listen["ok"] as? Bool, false)
        XCTAssertEqual(listen["code"] as? String, "unavailable")
        #endif
    }

    func testLightSensorIsUnavailable() async throws {
        let available = try await json(SensorsPlugin.invoke(method: "light_sensor_is_available", payloadJson: "{}"))
        XCTAssertEqual(available["ok"] as? Bool, true)
        XCTAssertEqual(available["data"] as? Bool, false)

        let listen = try await json(SensorsPlugin.invoke(method: "light_sensor_add_listener", payloadJson: "{}"))
        XCTAssertEqual(listen["ok"] as? Bool, false)
        XCTAssertEqual(listen["code"] as? String, "unavailable")

        let interval = try await json(SensorsPlugin.invoke(
            method: "light_sensor_set_update_interval",
            payloadJson: #"{"interval_ms":100}"#
        ))
        XCTAssertEqual(interval["code"] as? String, "unavailable")
    }

    func testStepRangeMustMoveForward() async throws {
        let body = try await json(SensorsPlugin.invoke(
            method: "pedometer_get_step_count",
            payloadJson: #"{"start":5,"end":1}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_range")
    }

    func testAccelerometerPermissionIsGranted() async throws {
        let body = try await json(SensorsPlugin.invoke(method: "accelerometer_get_permissions", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let data = try XCTUnwrap(body["data"] as? [String: Any])
        XCTAssertEqual(data["status"] as? String, "granted")
        XCTAssertEqual(data["expires"] as? String, "never")
        XCTAssertEqual(data["granted"] as? Bool, true)
        XCTAssertEqual(data["can_ask_again"] as? Bool, true)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
