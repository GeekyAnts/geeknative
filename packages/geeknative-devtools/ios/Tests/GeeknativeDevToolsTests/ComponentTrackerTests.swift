import XCTest
@testable import GeeknativeDevTools

final class ComponentTrackerTests: XCTestCase {
    override func setUp() {
        super.setUp()
        ComponentTracker.shared.setEnabled(true)
        ComponentTracker.shared.reset()
    }

    func testAggregatesUpdatesDurationsAndInstances() {
        ComponentTracker.shared.record(component: "HomeScreen", durationMs: 1.2, reason: "unknown", timestamp: 10)
        ComponentTracker.shared.record(component: "AppCard", instanceId: "home.welcome", durationMs: 0.3, reason: "unknown", timestamp: 11)
        ComponentTracker.shared.record(component: "AppCard", instanceId: "home.welcome", durationMs: 0.5, reason: "hot_reload", timestamp: 12)
        let snapshot = ComponentTracker.shared.snapshotObject()
        XCTAssertEqual(snapshot["totalUpdates"] as? UInt64, 3)
        let components = snapshot["components"] as? [[String: Any]] ?? []
        let card = components.first { $0["component"] as? String == "AppCard" }
        XCTAssertEqual(card?["updates"] as? UInt64, 2)
        XCTAssertEqual(card?["lastDurationMs"] as? Double, 0.5)
        XCTAssertEqual(card?["maxDurationMs"] as? Double, 0.5)
        XCTAssertEqual(card?["averageDurationMs"] as? Double, 0.4)
        XCTAssertEqual(card?["hotReload"] as? UInt64, 1)
        XCTAssertEqual(card?["unknown"] as? UInt64, 1)
        let instances = card?["instances"] as? [[String: Any]] ?? []
        XCTAssertEqual(instances.first?["instanceId"] as? String, "home.welcome")
        XCTAssertEqual(instances.first?["updates"] as? UInt64, 2)
    }

    func testPauseIgnoresEventsAndResetClearsMetrics() {
        ComponentTracker.shared.record(component: "SettingsScreen", durationMs: 2, timestamp: 1)
        ComponentTracker.shared.pause()
        ComponentTracker.shared.record(component: "SettingsScreen", durationMs: 4, timestamp: 2)
        XCTAssertEqual(ComponentTracker.shared.snapshotObject()["totalUpdates"] as? UInt64, 1)
        ComponentTracker.shared.resume()
        ComponentTracker.shared.record(component: "SettingsScreen", durationMs: 3, timestamp: 3)
        XCTAssertEqual(ComponentTracker.shared.snapshotObject()["totalUpdates"] as? UInt64, 2)
        ComponentTracker.shared.reset()
        XCTAssertEqual(ComponentTracker.shared.snapshotObject()["totalUpdates"] as? UInt64, 0)
    }

    func testDisabledRecordingIsANoOp() {
        ComponentTracker.shared.setEnabled(false)
        ComponentTracker.shared.record(component: "HomeScreen", durationMs: 1, timestamp: 1)
        XCTAssertEqual(ComponentTracker.shared.snapshotObject()["totalUpdates"] as? UInt64, 0)
    }

    func testTrackDefaultsInstanceIdAndUnknownReason() {
        DevTools.track("HomeScreen")
        let snapshot = ComponentTracker.shared.snapshotObject()
        let components = snapshot["components"] as? [[String: Any]] ?? []
        XCTAssertEqual(components.first?["component"] as? String, "HomeScreen")
        XCTAssertEqual(components.first?["unknown"] as? UInt64, 1)
        let instances = components.first?["instances"] as? [[String: Any]] ?? []
        XCTAssertEqual(instances.first?["instanceId"] as? String, "HomeScreen")
    }

    func testMeasureRecordsDurationAroundTheBody() {
        let value = DevTools.measure("AppCard", instanceId: "home.welcome") { 7 }
        XCTAssertEqual(value, 7)
        let components = ComponentTracker.shared.snapshotObject()["components"] as? [[String: Any]] ?? []
        XCTAssertEqual(components.first?["component"] as? String, "AppCard")
        XCTAssertGreaterThanOrEqual(components.first?["lastDurationMs"] as? Double ?? -1, 0)
    }

    func testUnknownPluginMethodIsAnErrorEnvelope() async throws {
        let body = try await json(DevToolsPlugin.invoke(method: "buzz", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    private func json(_ raw: String) async throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
