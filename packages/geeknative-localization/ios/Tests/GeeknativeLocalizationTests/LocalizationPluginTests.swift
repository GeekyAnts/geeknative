import XCTest
@testable import GeeknativeLocalization

final class LocalizationPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(LocalizationPlugin.invoke(method: "set_locale", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("set_locale") == true)
    }

    func testLocalesUseSnakeCaseFields() async throws {
        let body = try await json(LocalizationPlugin.invoke(method: "get_locales", payloadJson: "not json"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let data = try XCTUnwrap(body["data"] as? [[String: Any]])
        XCTAssertFalse(data.isEmpty)
        let first = data[0]
        let tag = try XCTUnwrap(first["language_tag"] as? String)
        XCTAssertFalse(tag.isEmpty)
        let direction = try XCTUnwrap(first["text_direction"] as? String)
        XCTAssertTrue(direction == "ltr" || direction == "rtl")
        let measurement = first["measurement_system"]
        XCTAssertTrue(measurement is NSNull || measurement as? String == "metric" || measurement as? String == "us" || measurement as? String == "uk")
        let temperature = first["temperature_unit"]
        XCTAssertTrue(temperature is NSNull || temperature as? String == "celsius" || temperature as? String == "fahrenheit")
        XCTAssertTrue(first.keys.contains("language_code"))
        XCTAssertTrue(first.keys.contains("language_script_code"))
        XCTAssertTrue(first.keys.contains("region_code"))
        XCTAssertTrue(first.keys.contains("language_region_code"))
        XCTAssertTrue(first.keys.contains("currency_code"))
        XCTAssertTrue(first.keys.contains("currency_symbol"))
        XCTAssertTrue(first.keys.contains("language_currency_code"))
        XCTAssertTrue(first.keys.contains("language_currency_symbol"))
        XCTAssertTrue(first.keys.contains("decimal_separator"))
        XCTAssertTrue(first.keys.contains("digit_grouping_separator"))
    }

    func testCalendarsReturnOneEntry() async throws {
        let body = try await json(LocalizationPlugin.invoke(method: "get_calendars", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let data = try XCTUnwrap(body["data"] as? [[String: Any]])
        XCTAssertEqual(data.count, 1)
        let calendar = data[0]
        let identifier = try XCTUnwrap(calendar["calendar"] as? String)
        XCTAssertFalse(identifier.isEmpty)
        let zone = try XCTUnwrap(calendar["time_zone"] as? String)
        XCTAssertFalse(zone.isEmpty)
        XCTAssertNotNil(calendar["uses_24hour_clock"] as? Bool)
        let weekday = try XCTUnwrap(calendar["first_weekday"] as? Int)
        XCTAssertTrue((1...7).contains(weekday))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
