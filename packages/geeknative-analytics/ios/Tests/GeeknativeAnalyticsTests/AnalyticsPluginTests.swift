import XCTest
@testable import GeeknativeAnalytics

final class AnalyticsPluginTests: XCTestCase {
    override func setUp() {
        super.setUp()
        AnalyticsPlugin.resetProviders()
    }

    override func tearDown() {
        AnalyticsPlugin.resetProviders()
        super.tearDown()
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(AnalyticsPlugin.invoke(method: "buzz", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("buzz") == true)
    }

    func testAnEmptyProviderListReturnsNotConfigured() async throws {
        let body = try await json(AnalyticsPlugin.invoke(method: "track", payloadJson: #"{"name":"purchase","params":{}}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "not_configured")
    }

    func testAPayloadThatIsNotJsonIsRejected() async throws {
        let body = try await json(AnalyticsPlugin.invoke(method: "track", payloadJson: "nope"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "Analytics payload is not JSON")
    }

    func testTrackAndScreenFanOutToEveryProvider() async throws {
        let first = RecordingProvider()
        let second = RecordingProvider()
        AnalyticsPlugin.use(first)
        AnalyticsPlugin.use(second)
        let tracked = try await json(AnalyticsPlugin.invoke(method: "track", payloadJson: #"{"name":"purchase","params":{"item":"mug","ok":true}}"#))
        XCTAssertEqual(tracked["ok"] as? Bool, true)
        _ = try await json(AnalyticsPlugin.invoke(method: "screen", payloadJson: #"{"name":"Home","params":{}}"#))
        for provider in [first, second] {
            XCTAssertEqual(provider.events.count, 2)
            XCTAssertEqual(provider.events[0].method, "track")
            XCTAssertEqual(provider.events[0].name, "purchase")
            XCTAssertEqual(provider.events[0].params["item"], .string("mug"))
            XCTAssertEqual(provider.events[0].params["ok"], .bool(true))
            XCTAssertEqual(provider.events[1].method, "screen")
            XCTAssertEqual(provider.events[1].name, "Home")
        }
    }

    func testEventsAreDroppedWhileCollectionIsDisabled() async throws {
        let provider = RecordingProvider()
        AnalyticsPlugin.use(provider)
        _ = try await json(AnalyticsPlugin.invoke(method: "set_collection_enabled", payloadJson: #"{"enabled":false}"#))
        let dropped = try await json(AnalyticsPlugin.invoke(method: "track", payloadJson: #"{"name":"purchase","params":{}}"#))
        XCTAssertEqual(dropped["ok"] as? Bool, true)
        XCTAssertEqual(provider.events.map(\.method), ["setCollectionEnabled"])
    }

    func testScreenMapsToScreenView() {
        let client = RecordingClient()
        let provider = GoogleAnalyticsProvider(client: client)
        provider.screen(name: "Home", params: ["from": .string("tab")])
        XCTAssertEqual(client.events.count, 1)
        XCTAssertEqual(client.events[0].name, "screen_view")
        XCTAssertEqual(client.events[0].params["screen_name"], .string("Home"))
        XCTAssertEqual(client.events[0].params["from"], .string("tab"))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}

private struct RecordedEvent {
    var method: String
    var name: String = ""
    var params: [String: AnalyticsValue] = [:]
}

private final class RecordingProvider: AnalyticsProvider, @unchecked Sendable {
    var events: [RecordedEvent] = []

    func track(name: String, params: [String: AnalyticsValue]) {
        events.append(RecordedEvent(method: "track", name: name, params: params))
    }

    func screen(name: String, params: [String: AnalyticsValue]) {
        events.append(RecordedEvent(method: "screen", name: name, params: params))
    }

    func identify(userId: String?) {
        events.append(RecordedEvent(method: "identify"))
    }

    func setUserProperty(name: String, value: AnalyticsValue) {
        events.append(RecordedEvent(method: "setUserProperty"))
    }

    func reset() {
        events.append(RecordedEvent(method: "reset"))
    }

    func setCollectionEnabled(_ enabled: Bool) {
        events.append(RecordedEvent(method: "setCollectionEnabled"))
    }
}

private final class RecordingClient: GoogleAnalyticsClient, @unchecked Sendable {
    var events: [(name: String, params: [String: AnalyticsValue])] = []

    func logEvent(name: String, params: [String: AnalyticsValue]) {
        events.append((name, params))
    }

    func setUserId(_ userId: String?) {}

    func setUserProperty(name: String, value: AnalyticsValue) {}

    func reset() {}

    func setCollectionEnabled(_ enabled: Bool) {}
}
