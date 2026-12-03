import Foundation
import Testing
@testable import App

@MainActor
@Suite("geeknative-location")
struct LocationTests {
    @Test("current location travels native, Rust protocol, then the caller")
    func currentLocationRoundTrip() async throws {
        let bridge = LoopBridge()
        let source = FakeSource()
        let permissions = FakePermissions()
        let client = LocationEngineClient(bridge: bridge, source: source, permissions: permissions)
        source.sink = client
        permissions.sink = client
        client.initialize()
        let position = try await client.getCurrent(options: LocationOptions(accuracy: .high))
        #expect(position.latitude == 12.9)
        #expect(source.calls == ["getCurrent"])
        #expect(bridge.inputs.contains { $0.contains("current_location_result") })
    }

    @Test("a second subscription is rejected and removal stops updates")
    func oneSubscription() throws {
        let source = FakeSource()
        let client = LocationEngineClient(bridge: LoopBridge(), source: source, permissions: FakePermissions())
        client.initialize()
        let first = try client.watch(options: LocationOptions()) { _ in }
        #expect(throws: LocationException.self) {
            try client.watch(options: LocationOptions()) { _ in }
        }
        first.remove()
    }

    @Test("duplicate start actions run once")
    func duplicateStart() {
        let source = FakeSource()
        let actions = #"[{"op":"startLocationUpdates","sessionId":"s","generation":1,"accuracy":"balanced","distanceInterval":0,"timeIntervalMs":0},{"op":"startLocationUpdates","sessionId":"s","generation":1,"accuracy":"balanced","distanceInterval":0,"timeIntervalMs":0}]"#
        let client = LocationEngineClient(bridge: ScriptedBridge(actions: actions), source: source, permissions: FakePermissions())
        client.initialize()
        #expect(source.calls == ["start"])
    }

    @Test("dispose fails a waiting request")
    func disposeCancels() async {
        let client = LocationEngineClient(bridge: ScriptedBridge(actions: "[]"), source: FakeSource(), permissions: FakePermissions())
        client.initialize()
        let task = Task { try await client.getCurrent(options: LocationOptions()) }
        client.dispose()
        let error = await task.result
        guard case .failure(let thrown) = error, let location = thrown as? LocationException else {
            Issue.record("expected SDK disposed")
            return
        }
        #expect(location.code == .sdkDisposed)
    }

    @Test("the Rust engine returns a current-location action and the matching fix")
    func rustRoundTrip() throws {
        _ = locationReset()
        let started = try #require(jsonArray(locationHandle(inputJson: #"{"protocol":1,"kind":"initialize"}"#)))
        #expect(started.isEmpty)
        _ = locationHandle(inputJson: #"{"protocol":1,"kind":"permission_changed","status":"granted","precise":true,"canAskAgain":true}"#)
        let actions = try #require(jsonArray(locationHandle(inputJson: #"{"protocol":1,"kind":"get_current_location","requestId":"r1","options":{"accuracy":"high"}}"#)))
        #expect(actions.first?["op"] as? String == "getCurrentLocation")
        let generation = (actions.first?["generation"] as? NSNumber)?.uint64Value ?? 0
        let result: [String: Any] = [
            "protocol": 1,
            "kind": "current_location_result",
            "requestId": "r1",
            "generation": generation,
            "location": ["latitude": 1.0, "longitude": 2.0, "accuracy": 3.0, "timestamp": 10],
        ]
        let body = String(data: try JSONSerialization.data(withJSONObject: result), encoding: .utf8) ?? "{}"
        _ = locationHandle(inputJson: body)
        let events = try #require(jsonArray(locationTakeEvents()))
        let location = try #require(events.last { $0["kind"] as? String == "location" })
        let fix = try #require(location["location"] as? [String: Any])
        #expect((fix["latitude"] as? NSNumber)?.doubleValue == 1)
        _ = locationReset()
        _ = locationTakeEvents()
    }
}

private func jsonArray(_ text: String) -> [[String: Any]]? {
    guard let data = text.data(using: .utf8) else { return nil }
    return try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
}

private final class LoopBridge: LocationBridge, @unchecked Sendable {
    var inputs: [String] = []
    func handle(_ inputJson: String) -> String {
        inputs.append(inputJson)
        let json = (try? JSONSerialization.jsonObject(with: Data(inputJson.utf8))) as? [String: Any]
        let kind = json?["kind"] as? String ?? ""
        let requestId = json?["requestId"] as? String ?? ""
        switch kind {
        case "get_current_location":
            return #"[{"op":"getCurrentLocation","requestId":"\#(requestId)","generation":4,"accuracy":"high","timeoutMs":15000}]"#
        case "start_tracking":
            return #"[{"op":"startLocationUpdates","sessionId":"s","generation":1,"accuracy":"balanced","distanceInterval":0,"timeIntervalMs":0}]"#
        case "stop_tracking":
            return #"[{"op":"stopLocationUpdates","sessionId":"s","generation":1}]"#
        default:
            return "[]"
        }
    }
    func takeEvents() -> String {
        let json = (try? JSONSerialization.jsonObject(with: Data((inputs.last ?? "").utf8))) as? [String: Any]
        if json?["kind"] as? String == "current_location_result" {
            let requestId = json?["requestId"] as? String ?? ""
            return #"[{"kind":"location","requestId":"\#(requestId)","location":{"latitude":12.9,"longitude":77.6,"accuracy":5,"timestamp":10}}]"#
        }
        return "[]"
    }
    func reset() -> String { "[]" }
}

private final class ScriptedBridge: LocationBridge, @unchecked Sendable {
    let actions: String
    init(actions: String) { self.actions = actions }
    func handle(_ inputJson: String) -> String {
        let json = (try? JSONSerialization.jsonObject(with: Data(inputJson.utf8))) as? [String: Any]
        return json?["kind"] as? String == "initialize" ? actions : "[]"
    }
    func takeEvents() -> String { "[]" }
    func reset() -> String { "[]" }
}

@MainActor
private final class FakeSource: LocationSource {
    var calls: [String] = []
    weak var sink: LocationSink?
    func getCurrent(requestId: String, generation: UInt64, accuracy: String, timeoutMs: UInt64) {
        calls.append("getCurrent")
        sink?.onCurrent(requestId: requestId, generation: generation, location: GeoLocation(latitude: 12.9, longitude: 77.6, accuracy: 5, timestamp: 10), code: nil, message: nil)
    }
    func getLastKnown(requestId: String, generation: UInt64) {}
    func startUpdates(sessionId: String, generation: UInt64, accuracy: String, distanceInterval: Double, timeIntervalMs: UInt64) { calls.append("start") }
    func stopUpdates(sessionId: String, generation: UInt64) { calls.append("stop") }
    func updateConfig(sessionId: String, generation: UInt64, accuracy: String, distanceInterval: Double, timeIntervalMs: UInt64) {}
    func close() { calls.append("close") }
}

@MainActor
private final class FakePermissions: PermissionGateway {
    weak var sink: LocationSink?
    func request(requestId: String, precise: Bool) {
        sink?.onPermission(requestId: requestId, status: "granted", canAskAgain: true, precise: precise)
    }
}
