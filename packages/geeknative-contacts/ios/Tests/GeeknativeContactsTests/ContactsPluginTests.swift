import XCTest
@testable import GeeknativeContacts

final class ContactsPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await ContactsPlugin.invoke(method: "draft", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    func testMissingContactIdIsInvalidPayload() async throws {
        let body = try json(await ContactsPlugin.invoke(method: "get_phones", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "Contact id is required")
    }

    func testGroupsNeedTheUsageDescription() async throws {
        let body = try json(await ContactsPlugin.invoke(method: "get_groups", payloadJson: "{}"))
        if body["ok"] as? Bool == true {
            XCTAssertNotNil(body["data"])
            return
        }
        let code = body["code"] as? String
        XCTAssertTrue(code == "not_allowed" || code == "permission_denied" || code == "unavailable")
    }

    func testBadJsonIsInvalidPayload() async throws {
        let body = try json(await ContactsPlugin.invoke(method: "delete", payloadJson: "{"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
