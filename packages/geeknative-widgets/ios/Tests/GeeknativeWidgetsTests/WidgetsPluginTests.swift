import XCTest
@testable import GeeknativeWidgets

final class WidgetsPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(WidgetsPlugin.invoke(method: "charge_now", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("charge_now") == true)
    }

    func testTimelineRoundTrip() async throws {
        let name = freshName("Counter")
        let missing = try await json(WidgetsPlugin.invoke(
            method: "update_timeline",
            payloadJson: #"{"name":"\#(name)","entries":[{"date":10,"props":{"count":1}}]}"#
        ))
        XCTAssertEqual(missing["code"] as? String, "missing_layout")

        let created = try await json(WidgetsPlugin.invoke(
            method: "create_widget",
            payloadJson: #"{"name":"\#(name)","initial_props":{"count":0}}"#
        ))
        XCTAssertEqual(created["ok"] as? Bool, true)
        XCTAssertTrue(created["data"] is NSNull)

        let updated = try await json(WidgetsPlugin.invoke(
            method: "update_timeline",
            payloadJson: #"{"name":"\#(name)","entries":[{"date":10,"props":{"count":1}},{"date":20,"props":{"count":2}}]}"#
        ))
        XCTAssertEqual(updated["ok"] as? Bool, true)

        let timeline = try await json(WidgetsPlugin.invoke(method: "get_timeline", payloadJson: #"{"name":"\#(name)"}"#))
        XCTAssertEqual(timeline["ok"] as? Bool, true)
        let entries = try XCTUnwrap(timeline["data"] as? [[String: Any]])
        XCTAssertEqual(entries.count, 2)
        XCTAssertEqual(number(entries[0]["date"]), 10)
        let props = try XCTUnwrap(entries[1]["props"] as? [String: Any])
        XCTAssertEqual(number(props["count"]), 2)

        let snapshot = try await json(WidgetsPlugin.invoke(
            method: "update_snapshot",
            payloadJson: #"{"name":"\#(name)","props":{"count":5}}"#
        ))
        XCTAssertEqual(snapshot["ok"] as? Bool, true)
        let after = try await json(WidgetsPlugin.invoke(method: "get_timeline", payloadJson: #"{"name":"\#(name)"}"#))
        let shown = try XCTUnwrap(after["data"] as? [[String: Any]])
        XCTAssertEqual(shown.count, 1)
        let shownProps = try XCTUnwrap(shown[0]["props"] as? [String: Any])
        XCTAssertEqual(number(shownProps["count"]), 5)

        let reloaded = try await json(WidgetsPlugin.invoke(method: "reload", payloadJson: #"{"name":"\#(name)"}"#))
        XCTAssertEqual(reloaded["ok"] as? Bool, true)

        let configured = try await json(WidgetsPlugin.invoke(
            method: "set_configuration_parameter_enum",
            payloadJson: #"{"name":"\#(name)","parameter_name":"city","options":[{"name":"San Francisco","value":"sf","subtitle":"CA"}]}"#
        ))
        XCTAssertEqual(configured["ok"] as? Bool, true)
    }

    func testBadTimelinePayload() async throws {
        let body = try await json(WidgetsPlugin.invoke(method: "update_timeline", payloadJson: "{}"))
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        let entries = try await json(WidgetsPlugin.invoke(
            method: "update_timeline",
            payloadJson: #"{"name":"Counter","entries":[{"date":true,"props":{}}]}"#
        ))
        XCTAssertEqual(entries["code"] as? String, "invalid_payload")
    }

    func testWidgetsDirectoryIsNullWithoutAnAppGroup() async throws {
        let body = try await json(WidgetsPlugin.invoke(method: "widgets_directory", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertTrue(body["data"] is NSNull)
    }

    func testLiveActivitiesReportARealResult() async throws {
        let enabled = try await json(WidgetsPlugin.invoke(method: "are_activities_enabled", payloadJson: "{}"))
        XCTAssertEqual(enabled["ok"] as? Bool, true)
        XCTAssertNotNil(enabled["data"] as? Bool)

        let name = freshName("Delivery")
        let early = try await json(WidgetsPlugin.invoke(
            method: "start",
            payloadJson: #"{"name":"\#(name)","props":{"eta_minutes":15}}"#
        ))
        XCTAssertEqual(early["code"] as? String, "missing_layout")

        let created = try await json(WidgetsPlugin.invoke(
            method: "create_live_activity",
            payloadJson: #"{"name":"\#(name)"}"#
        ))
        XCTAssertEqual(created["ok"] as? Bool, true)

        let started = try await json(WidgetsPlugin.invoke(
            method: "start",
            payloadJson: #"{"name":"\#(name)","props":{"eta_minutes":15},"url":"myapp://deliveries/1"}"#
        ))
        if started["ok"] as? Bool == true {
            let data = try XCTUnwrap(started["data"] as? [String: Any])
            XCTAssertNotNil(data["id"] as? String)
        } else {
            let code = started["code"] as? String
            XCTAssertTrue(code == "not_allowed" || code == "unavailable")
        }

        let missing = try await json(WidgetsPlugin.invoke(method: "get_push_token", payloadJson: #"{"id":"missing-activity"}"#))
        XCTAssertEqual(missing["code"] as? String, "not_found")
        let ended = try await json(WidgetsPlugin.invoke(
            method: "end",
            payloadJson: #"{"id":"missing-activity","dismissal_policy":"immediate"}"#
        ))
        XCTAssertEqual(ended["code"] as? String, "not_found")
        let policy = try await json(WidgetsPlugin.invoke(
            method: "end",
            payloadJson: #"{"id":"missing-activity","dismissal_policy":"soon"}"#
        ))
        XCTAssertEqual(policy["code"] as? String, "invalid_payload")
        let distant = try await json(WidgetsPlugin.invoke(
            method: "end",
            payloadJson: #"{"id":"missing-activity","dismissal_policy":{"after":9000000000000}}"#
        ))
        XCTAssertEqual(distant["code"] as? String, "invalid_payload")
    }

    func testCustomNotificationsAreUnavailable() async throws {
        let body = try await json(WidgetsPlugin.invoke(
            method: "post",
            payloadJson: #"{"name":"Order","props":{"status":"Preparing"}}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }

    private func freshName(_ prefix: String) -> String {
        "\(prefix)\(Int.random(in: 100000...999999))"
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }
}
