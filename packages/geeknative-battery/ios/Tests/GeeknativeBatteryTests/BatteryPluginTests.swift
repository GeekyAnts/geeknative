import XCTest
@testable import GeeknativeBattery

final class BatteryPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(BatteryPlugin.invoke(method: "charge_now", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("charge_now") == true)
    }

    func testSimulatorBatteryIsUnavailable() async throws {
        let available = try await json(BatteryPlugin.invoke(method: "is_available", payloadJson: "{}"))
        XCTAssertEqual(available["data"] as? Bool, false)

        let level = try await json(BatteryPlugin.invoke(method: "get_battery_level", payloadJson: "{}"))
        XCTAssertEqual(number(level["data"]), -1)

        let state = try await json(BatteryPlugin.invoke(method: "get_battery_state", payloadJson: "{}"))
        XCTAssertEqual(state["data"] as? String, "unknown")

        let optimization = try await json(BatteryPlugin.invoke(method: "is_battery_optimization_enabled", payloadJson: "{}"))
        XCTAssertEqual(optimization["data"] as? Bool, false)

        let lowPower = try await json(BatteryPlugin.invoke(method: "is_low_power_mode_enabled", payloadJson: "{}"))
        let power = try await json(BatteryPlugin.invoke(method: "get_power_state", payloadJson: "{}"))
        let data = try XCTUnwrap(power["data"] as? [String: Any])
        XCTAssertEqual(number(data["battery_level"]), -1)
        XCTAssertEqual(data["battery_state"] as? String, "unknown")
        XCTAssertEqual(data["low_power_mode"] as? Bool, lowPower["data"] as? Bool)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }
}
