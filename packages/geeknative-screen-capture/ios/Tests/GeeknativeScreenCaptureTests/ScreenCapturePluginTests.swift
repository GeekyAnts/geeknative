import UIKit
import XCTest
@testable import GeeknativeScreenCapture

final class ScreenCapturePluginTests: XCTestCase {
    override func tearDown() async throws {
        _ = await ScreenCapturePlugin.invoke(method: "disable_screenshot_detection", payloadJson: "{}")
        _ = await ScreenCapturePlugin.invoke(method: "disable_app_switcher_protection", payloadJson: "{}")
        for key in ["default", "checkout", "receipt"] {
            _ = await ScreenCapturePlugin.invoke(method: "allow_screen_capture", payloadJson: #"{"key":"\#(key)"}"#)
        }
        try await super.tearDown()
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(ScreenCapturePlugin.invoke(method: "record_screen", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("record_screen") == true)
    }

    func testCaptureProtectionIsAvailable() async throws {
        let available = try await json(ScreenCapturePlugin.invoke(method: "is_available", payloadJson: "{}"))
        XCTAssertEqual(available["ok"] as? Bool, true)
        XCTAssertEqual(available["data"] as? Bool, true)
        let permission = try await json(ScreenCapturePlugin.invoke(method: "get_permission", payloadJson: "{}"))
        XCTAssertEqual(permission["data"] as? String, "granted")
        let requested = try await json(ScreenCapturePlugin.invoke(method: "request_permission", payloadJson: "{}"))
        XCTAssertEqual(requested["data"] as? String, "granted")
    }

    func testPreventWithoutAKeyWindowIsUnavailable() async throws {
        let body = try await json(
            ScreenCapturePlugin.invoke(method: "prevent_screen_capture", payloadJson: #"{"key":"checkout"}"#)
        )
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "screen_capture_unavailable")
        let prevented = try await json(ScreenCapturePlugin.invoke(method: "is_screen_capture_prevented", payloadJson: "{}"))
        XCTAssertEqual(prevented["data"] as? Bool, false)
    }

    func testAnEmptyKeyIsRejected() async throws {
        let body = try await json(ScreenCapturePlugin.invoke(method: "prevent_screen_capture", payloadJson: #"{"key":""}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "screen capture key must not be empty")
    }

    func testAllowingAKeyThatWasNeverPreventedSucceeds() async throws {
        let body = try await json(ScreenCapturePlugin.invoke(method: "allow_screen_capture", payloadJson: #"{"key":"checkout"}"#))
        XCTAssertEqual(body["ok"] as? Bool, true)
    }

    func testScreenCaptureQueryReturnsABool() async throws {
        let body = try await json(ScreenCapturePlugin.invoke(method: "is_screen_captured", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertNotNil(body["data"] as? Bool)
    }

    func testScreenshotDetectionCountsAndClears() async throws {
        let enabled = try await json(ScreenCapturePlugin.invoke(method: "enable_screenshot_detection", payloadJson: "{}"))
        XCTAssertEqual(enabled["ok"] as? Bool, true)
        await postScreenshot()
        await postScreenshot()
        await drainMain()
        let first = try await count()
        XCTAssertEqual(first, 2)
        let cleared = try await count()
        XCTAssertEqual(cleared, 0)

        _ = await ScreenCapturePlugin.invoke(method: "disable_screenshot_detection", payloadJson: "{}")
        await postScreenshot()
        await drainMain()
        let after = try await count()
        XCTAssertEqual(after, 0)
    }

    func testBlurOutsideTheRangeIsRejected() async throws {
        let body = try await json(
            ScreenCapturePlugin.invoke(method: "enable_app_switcher_protection", payloadJson: #"{"blur_intensity":1.5}"#)
        )
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_argument")
        XCTAssertEqual(body["message"] as? String, "blur intensity must be a number between 0 and 1")
    }

    func testAppSwitcherProtectionCanBeEnabledAndRemoved() async throws {
        let enabled = try await json(
            ScreenCapturePlugin.invoke(method: "enable_app_switcher_protection", payloadJson: #"{"blur_intensity":0.25}"#)
        )
        XCTAssertEqual(enabled["ok"] as? Bool, true)
        let disabled = try await json(ScreenCapturePlugin.invoke(method: "disable_app_switcher_protection", payloadJson: "{}"))
        XCTAssertEqual(disabled["ok"] as? Bool, true)
    }

    private func postScreenshot() async {
        await MainActor.run {
            NotificationCenter.default.post(name: UIApplication.userDidTakeScreenshotNotification, object: nil)
        }
    }

    private func drainMain() async {
        await withCheckedContinuation { continuation in
            DispatchQueue.main.async { continuation.resume() }
        }
    }

    private func count() async throws -> Int {
        let body = try await json(ScreenCapturePlugin.invoke(method: "take_screenshot_events", payloadJson: "{}"))
        let data = try XCTUnwrap(body["data"] as? [String: Any])
        return try XCTUnwrap(data["count"] as? Int)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
