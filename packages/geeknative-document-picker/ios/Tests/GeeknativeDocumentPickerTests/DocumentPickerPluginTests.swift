import XCTest
@testable import GeeknativeDocumentPicker

final class DocumentPickerPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await DocumentPickerPlugin.invoke(method: "open", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("open") == true)
    }

    func testABrokenPayloadCannotBeRead() async throws {
        let body = try json(await DocumentPickerPlugin.invoke(method: "pick", payloadJson: "not-json"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }

    func testOptionsKeepTheTypeFilter() {
        let options = DocumentPickOptions.parse(#"{"types":["application/pdf",".txt"],"multiple":true,"copy_to_cache":false}"#)
        XCTAssertEqual(options?.types, ["application/pdf", ".txt"])
        XCTAssertEqual(options?.multiple, true)
        XCTAssertEqual(options?.copyToCache, false)
        XCTAssertEqual(options?.contentTypes.count, 2)
    }

    func testAnEmptyTypeListMeansAnyFile() {
        let options = DocumentPickOptions.parse(#"{"types":[]}"#)
        XCTAssertEqual(options?.copyToCache, true)
        XCTAssertEqual(options?.contentTypes, [.item])
    }
}

private func json(_ raw: String) throws -> [String: Any] {
    let data = try XCTUnwrap(raw.data(using: .utf8))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
}
