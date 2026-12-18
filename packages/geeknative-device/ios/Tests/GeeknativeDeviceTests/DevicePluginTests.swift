import XCTest
@testable import GeeknativeDevice

final class DevicePluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(DevicePlugin.invoke(method: "reboot", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("reboot") == true)
    }

    func testSimulatorInfoIsAnApplePhone() async throws {
        let body = try await json(DevicePlugin.invoke(method: "get_info", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let data = try XCTUnwrap(body["data"] as? [String: Any])
        XCTAssertEqual(data["brand"] as? String, "Apple")
        XCTAssertEqual(data["manufacturer"] as? String, "Apple")
        XCTAssertEqual(data["is_device"] as? Bool, false)
        XCTAssertEqual(data["model_name"] as? String, "Simulator")
        XCTAssertEqual(data["device_type"] as? String, "phone")
        XCTAssertTrue(data["design_name"] is NSNull)
        XCTAssertTrue(data["platform_api_level"] is NSNull)

        let type = try await json(DevicePlugin.invoke(method: "get_device_type", payloadJson: "{}"))
        XCTAssertEqual(type["data"] as? String, "phone")
    }

    func testUptimeIsPositiveAndAndroidOnlyFieldsAreEmpty() async throws {
        let uptime = try await json(DevicePlugin.invoke(method: "get_uptime", payloadJson: "{}"))
        XCTAssertGreaterThan(try XCTUnwrap(number(uptime["data"])), 0)

        let memory = try await json(DevicePlugin.invoke(method: "get_max_memory", payloadJson: "{}"))
        XCTAssertTrue(memory["data"] is NSNull)

        let features = try await json(DevicePlugin.invoke(method: "get_platform_features", payloadJson: "{}"))
        let names = try XCTUnwrap(features["data"] as? [Any])
        XCTAssertTrue(names.isEmpty)

        let blank = try await json(DevicePlugin.invoke(method: "has_platform_feature", payloadJson: #"{"feature":""}"#))
        XCTAssertEqual(blank["code"] as? String, "invalid_argument")
        let named = try await json(DevicePlugin.invoke(method: "has_platform_feature", payloadJson: #"{"feature":"android.hardware.touchscreen"}"#))
        XCTAssertEqual(named["data"] as? Bool, false)

        let rooted = try await json(DevicePlugin.invoke(method: "is_rooted_experimental", payloadJson: "{}"))
        XCTAssertEqual(rooted["data"] as? Bool, false)
        let sideloading = try await json(DevicePlugin.invoke(method: "is_sideloading_enabled", payloadJson: "{}"))
        XCTAssertEqual(sideloading["data"] as? Bool, false)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }
}
