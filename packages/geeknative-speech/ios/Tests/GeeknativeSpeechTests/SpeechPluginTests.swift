import XCTest
@testable import GeeknativeSpeech

final class SpeechPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await SpeechPlugin.invoke(method: "sing", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("sing") == true)
    }

    func testSpeakRejectsAPayloadWithoutText() async throws {
        let body = try json(await SpeechPlugin.invoke(method: "speak", payloadJson: "{}"))
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "speak needs text")
    }

    func testSpeakRejectsAnUnknownVoice() async throws {
        let body = try json(await SpeechPlugin.invoke(method: "speak", payloadJson: #"{"text":"Hi","voice":"not-a-real-voice"}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_voice")
    }

    func testSpeakStopAndSpeakingState() async throws {
        let spoken = try json(await SpeechPlugin.invoke(method: "speak", payloadJson: #"{"text":"Hi","pitch":1,"rate":1,"volume":1}"#))
        XCTAssertEqual(spoken["ok"] as? Bool, true)
        let stopped = try json(await SpeechPlugin.invoke(method: "stop", payloadJson: "{}"))
        XCTAssertEqual(stopped["ok"] as? Bool, true)
        let speaking = try json(await SpeechPlugin.invoke(method: "is_speaking", payloadJson: "{}"))
        XCTAssertEqual(speaking["ok"] as? Bool, true)
        XCTAssertNotNil(speaking["data"] as? Bool)
    }

    func testPauseAndResumeReturnOk() async throws {
        let paused = try json(await SpeechPlugin.invoke(method: "pause", payloadJson: "{}"))
        XCTAssertEqual(paused["ok"] as? Bool, true)
        let resumed = try json(await SpeechPlugin.invoke(method: "resume", payloadJson: "{}"))
        XCTAssertEqual(resumed["ok"] as? Bool, true)
    }

    func testVoicesAreRecords() async throws {
        let body = try json(await SpeechPlugin.invoke(method: "get_voices", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let voices = try XCTUnwrap(body["data"] as? [[String: String]])
        if let voice = voices.first {
            XCTAssertNotNil(voice["identifier"])
            XCTAssertNotNil(voice["name"])
            XCTAssertTrue(["Default", "Enhanced"].contains(voice["quality"]))
            XCTAssertNotNil(voice["language"])
        }
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
