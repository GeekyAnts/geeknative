import XCTest
@testable import GeeknativeClipboard

final class ClipboardPluginTests: XCTestCase {
    private let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

    override func setUp() async throws {
        _ = await ClipboardPlugin.invoke(method: "take_clipboard_events", payloadJson: "{}")
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(ClipboardPlugin.invoke(method: "paste", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("paste") == true)
    }

    func testStringRoundTrip() async throws {
        let wrote = try await json(ClipboardPlugin.invoke(
            method: "set_string",
            payloadJson: #"{"text":"hello","input_format":"plain_text","is_sensitive":false,"local_only":true}"#
        ))
        XCTAssertEqual(wrote["data"] as? Bool, true)
        let read = try await json(ClipboardPlugin.invoke(
            method: "get_string",
            payloadJson: #"{"preferred_format":"plain_text"}"#
        ))
        XCTAssertEqual(read["data"] as? String, "hello")
        let has = try await json(ClipboardPlugin.invoke(method: "has_string", payloadJson: "{}"))
        XCTAssertEqual(has["data"] as? Bool, true)
    }

    func testHtmlRoundTrip() async throws {
        let wrote = try await json(ClipboardPlugin.invoke(
            method: "set_string",
            payloadJson: #"{"text":"<b>hi</b>","input_format":"html"}"#
        ))
        XCTAssertEqual(wrote["ok"] as? Bool, true)
        let html = try await json(ClipboardPlugin.invoke(
            method: "get_string",
            payloadJson: #"{"preferred_format":"html"}"#
        ))
        XCTAssertEqual(html["data"] as? String, "<b>hi</b>")
        let plain = try await json(ClipboardPlugin.invoke(method: "get_string", payloadJson: "{}"))
        XCTAssertEqual(plain["data"] as? String, "hi")
    }

    func testImageRoundTrip() async throws {
        let wrote = try await json(ClipboardPlugin.invoke(
            method: "set_image",
            payloadJson: #"{"base64":"\#(png)","is_sensitive":false}"#
        ))
        XCTAssertEqual(wrote["ok"] as? Bool, true)
        XCTAssertTrue(wrote["data"] is NSNull)
        let read = try await json(ClipboardPlugin.invoke(
            method: "get_image",
            payloadJson: #"{"format":"png","jpeg_quality":1}"#
        ))
        let data = try XCTUnwrap(read["data"] as? [String: Any])
        XCTAssertTrue((data["data"] as? String)?.hasPrefix("data:image/png;base64,") == true)
        let size = try XCTUnwrap(data["size"] as? [String: Any])
        XCTAssertEqual(size["width"] as? Int, 1)
        XCTAssertEqual(size["height"] as? Int, 1)
        let has = try await json(ClipboardPlugin.invoke(method: "has_image", payloadJson: "{}"))
        XCTAssertEqual(has["data"] as? Bool, true)
    }

    func testUrlRoundTrip() async throws {
        let wrote = try await json(ClipboardPlugin.invoke(
            method: "set_url",
            payloadJson: #"{"url":"https://example.com/path"}"#
        ))
        XCTAssertEqual(wrote["ok"] as? Bool, true)
        XCTAssertTrue(wrote["data"] is NSNull)
        let read = try await json(ClipboardPlugin.invoke(method: "get_url", payloadJson: "{}"))
        XCTAssertEqual(read["data"] as? String, "https://example.com/path")
        let has = try await json(ClipboardPlugin.invoke(method: "has_url", payloadJson: "{}"))
        XCTAssertEqual(has["data"] as? Bool, true)
    }

    func testABadUrlAndAnEmptyImageAreRejected() async throws {
        let url = try await json(ClipboardPlugin.invoke(method: "set_url", payloadJson: #"{"url":"not a url"}"#))
        XCTAssertEqual(url["code"] as? String, "invalid_argument")
        let image = try await json(ClipboardPlugin.invoke(method: "set_image", payloadJson: #"{"base64":""}"#))
        XCTAssertEqual(image["code"] as? String, "invalid_argument")
        let quality = try await json(ClipboardPlugin.invoke(
            method: "get_image",
            payloadJson: #"{"format":"jpeg","jpeg_quality":2}"#
        ))
        XCTAssertEqual(quality["code"] as? String, "invalid_argument")
    }

    func testAStringWriteIsAClipboardEvent() async throws {
        _ = await ClipboardPlugin.invoke(
            method: "set_string",
            payloadJson: #"{"text":"hello","input_format":"plain_text"}"#
        )
        let body = try await json(ClipboardPlugin.invoke(method: "take_clipboard_events", payloadJson: "{}"))
        let events = try XCTUnwrap(body["data"] as? [[String: Any]])
        XCTAssertEqual(events.count, 1)
        let types = try XCTUnwrap(events[0]["content_types"] as? [String])
        XCTAssertTrue(types.contains("plain_text"))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
