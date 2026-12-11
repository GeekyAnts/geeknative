import XCTest
@testable import GeeknativeImagePicker

final class ImagePickerPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await ImagePickerPlugin.invoke(method: "crop", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("crop") == true)
    }

    func testCameraPermissionIsOneOfTheKnownStates() async throws {
        let body = try json(await ImagePickerPlugin.invoke(method: "get_camera_permission", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let state = try XCTUnwrap(body["data"] as? String)
        XCTAssertTrue(["granted", "denied", "undetermined"].contains(state))
    }

    func testLibraryPermissionIsOneOfTheKnownStates() async throws {
        let body = try json(await ImagePickerPlugin.invoke(method: "get_media_library_permission", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let state = try XCTUnwrap(body["data"] as? String)
        XCTAssertTrue(["granted", "denied", "undetermined"].contains(state))
    }

    func testMultipleSelectionIgnoresEditing() {
        let both = PickOptions.parse(#"{"allows_editing":true,"allows_multiple":true,"selection_limit":4}"#)
        XCTAssertEqual(both?.allowsMultiple, true)
        XCTAssertEqual(both?.editingApplies, false)
        XCTAssertEqual(both?.selectionLimit, 4)
        let single = PickOptions.parse(#"{"allows_editing":true,"allows_multiple":false,"camera_facing":"front","quality":0.4}"#)
        XCTAssertEqual(single?.editingApplies, true)
        XCTAssertEqual(single?.cameraFacing, "front")
        XCTAssertEqual(single?.quality, 0.4)
    }

    func testABrokenPayloadCannotBeRead() async throws {
        let body = try json(await ImagePickerPlugin.invoke(method: "launch_library", payloadJson: "not-json"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }
}

private func json(_ raw: String) throws -> [String: Any] {
    let data = try XCTUnwrap(raw.data(using: .utf8))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
}
