import XCTest
@testable import GeeknativeHinge

final class HingePluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(HingePlugin.invoke(method: "fold", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("fold") == true)
    }

    func testADeviceWithoutHingeUpdatesReturnsNull() async throws {
        let available = try await json(HingePlugin.invoke(method: "is_available", payloadJson: "{}"))
        let hinge = try await json(HingePlugin.invoke(method: "get_hinge", payloadJson: "{}"))
        XCTAssertEqual(hinge["ok"] as? Bool, true)
        if available["data"] as? Bool == true {
            if let reading = hinge["data"] as? [String: Any] {
                XCTAssertNotNil(reading["angle"] as? Double ?? (reading["angle"] as? NSNumber)?.doubleValue)
                let names = ["closed", "partially_open", "fully_open", "unknown"]
                XCTAssertTrue(names.contains(reading["status"] as? String ?? ""))
            } else {
                XCTAssertTrue(hinge["data"] is NSNull)
            }
        } else {
            XCTAssertEqual(available["data"] as? Bool, false)
            XCTAssertTrue(hinge["data"] is NSNull)
        }
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
