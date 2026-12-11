import XCTest
@testable import GeeknativeVideo

final class VideoPluginTests: XCTestCase {
    override func setUp() async throws {
        await VideoSession.shared.reset()
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await VideoPlugin.invoke(method: "fly", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    func testPlayNeedsASource() async throws {
        let body = try json(await VideoPlugin.invoke(method: "play", payloadJson: "{}"))
        XCTAssertEqual(body["code"] as? String, "no_source")
        let status = try json(await VideoPlugin.invoke(method: "get_status", payloadJson: "{}"))
        let data = try XCTUnwrap(status["data"] as? [String: Any])
        XCTAssertEqual(data["status"] as? String, "idle")
        XCTAssertEqual(data["volume"] as? Double, 1)
    }

    func testReplaceRejectsAUriWithoutAMediaScheme() async throws {
        let body = try json(await VideoPlugin.invoke(method: "replace", payloadJson: #"{"uri":"clip.mp4"}"#))
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertNil(videoURL("clip.mp4"))
        XCTAssertNotNil(videoURL("https://example.com/a.mp4"))
        XCTAssertNotNil(videoURL("file:///tmp/a.mp4"))
    }

    func testVolumeRateAndSeekStayInRange() async throws {
        let volume = try json(await VideoPlugin.invoke(method: "set_volume", payloadJson: #"{"volume":2}"#))
        XCTAssertEqual(volume["ok"] as? Bool, true)
        let rate = try json(await VideoPlugin.invoke(method: "set_playback_rate", payloadJson: #"{"rate":-3}"#))
        XCTAssertEqual(rate["ok"] as? Bool, true)
        let looped = try json(await VideoPlugin.invoke(method: "set_loop", payloadJson: #"{"loop":true}"#))
        XCTAssertEqual(looped["ok"] as? Bool, true)
        XCTAssertEqual(clampTime(-4, duration: 0), 0)
        XCTAssertEqual(clampTime(12, duration: 10), 10)
        let status = try json(await VideoPlugin.invoke(method: "get_status", payloadJson: "{}"))
        let data = try XCTUnwrap(status["data"] as? [String: Any])
        XCTAssertEqual(data["volume"] as? Double, 1)
        XCTAssertEqual(data["playback_rate"] as? Double, 0)
        XCTAssertEqual(data["loop"] as? Bool, true)
        XCTAssertNil(data["uri"])
    }

    func testNullReplaceKeepsVolumeAndClearsTheSource() async throws {
        _ = await VideoPlugin.invoke(method: "set_volume", payloadJson: #"{"volume":0.25}"#)
        _ = await VideoPlugin.invoke(method: "set_muted", payloadJson: #"{"muted":true}"#)
        let cleared = try json(await VideoPlugin.invoke(method: "replace", payloadJson: #"{"uri":null}"#))
        XCTAssertEqual(cleared["ok"] as? Bool, true)
        let status = try json(await VideoPlugin.invoke(method: "get_status", payloadJson: "{}"))
        let data = try XCTUnwrap(status["data"] as? [String: Any])
        XCTAssertEqual(data["status"] as? String, "idle")
        XCTAssertEqual(data["volume"] as? Double, 0.25)
        XCTAssertEqual(data["muted"] as? Bool, true)
    }

    func testSecondsMustBeANumber() async throws {
        let body = try json(await VideoPlugin.invoke(method: "seek_by", payloadJson: "{}"))
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
