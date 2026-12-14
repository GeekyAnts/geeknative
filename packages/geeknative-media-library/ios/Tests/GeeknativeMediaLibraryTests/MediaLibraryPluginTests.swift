import XCTest
@testable import GeeknativeMediaLibrary

final class MediaLibraryPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await MediaLibraryPlugin.invoke(method: "crop", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    func testPermissionIsOneOfTheKnownStates() async throws {
        let body = try json(await MediaLibraryPlugin.invoke(method: "get_permission", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let state = try XCTUnwrap(body["data"] as? String)
        XCTAssertTrue(["granted", "denied", "limited", "undetermined"].contains(state))
    }

    func testAQueryReadsTheCursorAndMediaType() {
        let query = AssetQuery.parse(#"{"first":10,"after":"offset:40","media_type":"video","sort":"creation_time_asc","album_id":"trip"}"#)
        XCTAssertEqual(query?.first, 10)
        XCTAssertEqual(query?.offset, 40)
        XCTAssertEqual(query?.mediaType, "video")
        XCTAssertEqual(query?.phMediaType, .video)
        XCTAssertEqual(query?.albumId, "trip")
        XCTAssertEqual(query?.sort, "creation_time_asc")
    }

    func testAZeroPageSizeBecomesTwenty() {
        let query = AssetQuery.parse(#"{"first":0}"#)
        XCTAssertEqual(query?.first, 20)
        XCTAssertEqual(query?.phMediaType, .image)
    }

    func testABrokenQueryCannotBeRead() async throws {
        let body = try json(await MediaLibraryPlugin.invoke(method: "get_assets", payloadJson: "not-json"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        let code = body["code"] as? String
        XCTAssertTrue(code == "unavailable" || code == "permission_denied")
    }
}

private func json(_ raw: String) throws -> [String: Any] {
    let data = try XCTUnwrap(raw.data(using: .utf8))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
}
