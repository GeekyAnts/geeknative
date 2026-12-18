import XCTest
@testable import GeeknativeCalendar

final class CalendarPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await CalendarPlugin.invoke(method: "draft", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    func testMissingCalendarIdIsInvalidPayload() async throws {
        let body = try json(await CalendarPlugin.invoke(method: "get_calendar", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
        XCTAssertEqual(body["message"] as? String, "CalendarId is required")
    }

    func testAttendeeChangesAreUnavailable() async throws {
        let body = try json(await CalendarPlugin.invoke(
            method: "create_attendee",
            payloadJson: #"{"event_id":"event-1","email":"a@example.com","name":"Ada"}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }

    func testExtendedPropertiesAreUnavailable() async throws {
        let body = try json(await CalendarPlugin.invoke(
            method: "get_extended_properties",
            payloadJson: #"{"event_id":"event-1"}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }

    func testBadJsonIsInvalidPayload() async throws {
        let body = try json(await CalendarPlugin.invoke(method: "get_event", payloadJson: "{"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
