import SwiftUI
import WidgetKit
import XCTest
@testable import GeeknativeWidgets

private struct SampleCounterProps: Codable, Sendable, Equatable {
    var title: String
    var count: Int
    var active: Bool? = nil
}

private struct SampleHomeWidget: GeeknativeHomeWidget {
    static let kind = "SampleHomeWidget"
    static let displayName = "Sample Counter"
    static let widgetDescription = "Counts taps from the Home Screen."
    static let defaultProps = SampleCounterProps(title: "Default", count: 0)

    func render(props: SampleCounterProps, environment: GeeknativeWidgetEnvironment) -> some View {
        VStack {
            Text(props.title)
            Text("\(props.count)")
            GeeknativeWidgetButton(widget: Self.kind, target: "increment", incrementField: "count", by: 1) {
                Text("+1")
            }
        }
    }
}

final class WidgetsPluginTests: XCTestCase {
    override func tearDown() {
        WidgetsStore.setContainerOverrideURL(nil)
        _ = WidgetsStore.takeInteractions()
        super.tearDown()
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(WidgetsPlugin.invoke(method: "charge_now", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("charge_now") == true)
    }

    func testTimelineInitialPropsSnapshotAndProviderResolution() async throws {
        let name = freshName("Counter")
        let missing = try await json(WidgetsPlugin.invoke(
            method: "update_timeline",
            payloadJson: #"{"name":"\#(name)","entries":[{"date":10,"props":{"title":"Soon","count":1}}]}"#
        ))
        XCTAssertEqual(missing["code"] as? String, "missing_layout")

        let created = try await json(WidgetsPlugin.invoke(
            method: "create_widget",
            payloadJson: #"{"name":"\#(name)","initial_props":{"title":"Initial","count":0}}"#
        ))
        XCTAssertEqual(created["ok"] as? Bool, true)
        XCTAssertTrue(created["data"] is NSNull)

        // Initial props are served immediately before any snapshot or timeline update.
        let initialSnap = try await json(WidgetsPlugin.invoke(method: "get_snapshot", payloadJson: #"{"name":"\#(name)"}"#))
        let initialData = try XCTUnwrap(initialSnap["data"] as? [String: Any])
        XCTAssertEqual(initialData["title"] as? String, "Initial")
        XCTAssertEqual(number(initialData["count"]), 0)

        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let futureMs = nowMs + 60_000
        let updated = try await json(WidgetsPlugin.invoke(
            method: "update_timeline",
            payloadJson: #"{"name":"\#(name)","entries":[{"date":\#(nowMs - 1_000),"props":{"title":"Now","count":1}},{"date":\#(futureMs),"props":{"title":"Later","count":2}}]}"#
        ))
        XCTAssertEqual(updated["ok"] as? Bool, true)

        let timeline = try await json(WidgetsPlugin.invoke(method: "get_timeline", payloadJson: #"{"name":"\#(name)"}"#))
        XCTAssertEqual(timeline["ok"] as? Bool, true)
        let entries = try XCTUnwrap(timeline["data"] as? [[String: Any]])
        XCTAssertEqual(entries.count, 2)
        let props = try XCTUnwrap(entries[1]["props"] as? [String: Any])
        XCTAssertEqual(number(props["count"]), 2)

        // Verify TimelineProvider resolves current + future scheduled entries.
        let resolved = WidgetsStore.resolvedTimelineEntries(
            for: name,
            defaultProps: SampleCounterProps(title: "Fallback", count: -1),
            now: Date(timeIntervalSince1970: TimeInterval(nowMs) / 1000.0)
        )
        XCTAssertEqual(resolved.count, 2)
        XCTAssertEqual(resolved[0].props, SampleCounterProps(title: "Now", count: 1))
        XCTAssertEqual(resolved[1].props, SampleCounterProps(title: "Later", count: 2))

        let snapshot = try await json(WidgetsPlugin.invoke(
            method: "update_snapshot",
            payloadJson: #"{"name":"\#(name)","props":{"title":"Instant","count":5}}"#
        ))
        XCTAssertEqual(snapshot["ok"] as? Bool, true)
        let after = try await json(WidgetsPlugin.invoke(method: "get_timeline", payloadJson: #"{"name":"\#(name)"}"#))
        let shown = try XCTUnwrap(after["data"] as? [[String: Any]])
        XCTAssertEqual(shown.count, 1)
        let shownProps = try XCTUnwrap(shown[0]["props"] as? [String: Any])
        XCTAssertEqual(number(shownProps["count"]), 5)

        let reloaded = try await json(WidgetsPlugin.invoke(method: "reload", payloadJson: #"{"name":"\#(name)"}"#))
        XCTAssertEqual(reloaded["ok"] as? Bool, true)
        let reloadedAll = try await json(WidgetsPlugin.invoke(method: "reload_all", payloadJson: "{}"))
        XCTAssertEqual(reloadedAll["ok"] as? Bool, true)

        let configured = try await json(WidgetsPlugin.invoke(
            method: "set_configuration_parameter_enum",
            payloadJson: #"{"name":"\#(name)","parameter_name":"city","options":[{"name":"San Francisco","value":"sf","subtitle":"CA"}]}"#
        ))
        XCTAssertEqual(configured["ok"] as? Bool, true)
        XCTAssertEqual(WidgetsStore.configurationOptions(name, parameter: "city").count, 1)
    }

    func testInteractiveIntentUpdatesPropsAndQueuesInteractionEvents() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("geeknative-widgets-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        WidgetsStore.setContainerOverrideURL(dir)

        let directory = try await json(WidgetsPlugin.invoke(method: "widgets_directory", payloadJson: "{}"))
        XCTAssertEqual(directory["ok"] as? Bool, true)
        XCTAssertTrue((directory["data"] as? String)?.hasPrefix("file://") == true)

        let name = freshName("Interactive")
        _ = try await json(WidgetsPlugin.invoke(
            method: "create_widget",
            payloadJson: #"{"name":"\#(name)","initial_props":{"title":"Tap test","count":2,"active":false}}"#
        ))

        // Simulate tapping an interactive +1 button on the Home Screen widget via AppIntent.
        let incIntent = GeeknativeWidgetActionIntent(
            widgetName: name,
            target: "increment",
            patchPropsJson: #"{"$inc":{"count":1},"$toggle":["active"]}"#
        )
        _ = try await incIntent.perform()

        let snapAfterTap = try await json(WidgetsPlugin.invoke(method: "get_snapshot", payloadJson: #"{"name":"\#(name)"}"#))
        let snapProps = try XCTUnwrap(snapAfterTap["data"] as? [String: Any])
        XCTAssertEqual(number(snapProps["count"]), 3)
        XCTAssertEqual(snapProps["active"] as? Bool, true)

        let eventsBody = try await json(WidgetsPlugin.invoke(method: "take_user_interactions", payloadJson: "{}"))
        let events = try XCTUnwrap(eventsBody["data"] as? [[String: Any]])
        XCTAssertEqual(events.count, 1)
        XCTAssertEqual(events[0]["source"] as? String, name)
        XCTAssertEqual(events[0]["target"] as? String, "increment")
        let eventProps = try XCTUnwrap(events[0]["props"] as? [String: Any])
        XCTAssertEqual(number(eventProps["count"]), 3)

        // Subsequent drain returns empty.
        let drained = try await json(WidgetsPlugin.invoke(method: "take_user_interactions", payloadJson: "{}"))
        XCTAssertEqual((drained["data"] as? [[String: Any]])?.count, 0)

        // Compile-check GeeknativeHomeWidget conformance.
        _ = await MainActor.run { SampleHomeWidget() }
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

        let pinSupported = try await json(WidgetsPlugin.invoke(method: "is_pin_widget_supported", payloadJson: "{}"))
        XCTAssertEqual(pinSupported["ok"] as? Bool, true)
        XCTAssertEqual(pinSupported["data"] as? Bool, false)

        let pinReq = try await json(WidgetsPlugin.invoke(method: "request_pin_widget", payloadJson: #"{"name":"Counter"}"#))
        XCTAssertEqual(pinReq["code"] as? String, "unavailable")

        let placed = try await json(WidgetsPlugin.invoke(method: "get_placed_widgets", payloadJson: "{}"))
        XCTAssertEqual(placed["ok"] as? Bool, true)
        XCTAssertNotNil(placed["data"] as? [Any])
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
