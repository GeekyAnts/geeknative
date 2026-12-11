import MessageUI
import XCTest
@testable import GeeknativeSms

final class SmsPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await SmsPlugin.invoke(method: "draft", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    func testAvailabilityMatchesTheComposer() async throws {
        let available = await MainActor.run { MFMessageComposeViewController.canSendText() }
        let body = try json(await SmsPlugin.invoke(method: "is_available", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertEqual(body["data"] as? Bool, available)
    }

    func testSendWhenTheComposerIsUnavailable() async throws {
        let available = await MainActor.run { MFMessageComposeViewController.canSendText() }
        try XCTSkipIf(available, "This device can present the composer")
        let body = try json(await SmsPlugin.invoke(
            method: "send_sms",
            payloadJson: #"{"addresses":["555"],"message":"Hi"}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }

    func testParseRequiresAnAddress() {
        guard case .failure(let failure) = SmsRequest.parse(#"{"addresses":[],"message":"Hi"}"#) else {
            return XCTFail("expected a failure")
        }
        XCTAssertEqual(failure.message, "send_sms needs at least one address")
    }

    func testParseKeepsEveryAttachment() throws {
        let raw = #"{"addresses":["555","666"],"message":"Hi","attachments":[{"uri":"file:///a.png","mime_type":"image/png","filename":"a.png"}]}"#
        let request = try XCTUnwrap(try? SmsRequest.parse(raw).get())
        XCTAssertEqual(request.addresses, ["555", "666"])
        XCTAssertEqual(request.message, "Hi")
        XCTAssertEqual(request.attachments.count, 1)
        XCTAssertEqual(request.attachments[0].filename, "a.png")
    }

    func testComposerResults() throws {
        let sent = try json(smsResultEnvelope(.sent))
        XCTAssertEqual((sent["data"] as? [String: String])?["result"], "sent")
        let cancelled = try json(smsResultEnvelope(.cancelled))
        XCTAssertEqual((cancelled["data"] as? [String: String])?["result"], "cancelled")
        let failed = try json(smsResultEnvelope(.failed))
        XCTAssertEqual(failed["ok"] as? Bool, false)
        XCTAssertEqual(failed["code"] as? String, "send_failed")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
