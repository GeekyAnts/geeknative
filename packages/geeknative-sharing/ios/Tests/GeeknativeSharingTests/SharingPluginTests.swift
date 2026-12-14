import XCTest
@testable import GeeknativeSharing

final class SharingPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await SharingPlugin.invoke(method: "draft", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("draft") == true)
    }

    func testAvailabilityIsTrue() async throws {
        let body = try json(await SharingPlugin.invoke(method: "is_available", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        XCTAssertEqual(body["data"] as? Bool, true)
    }

    func testShareRejectsARemoteUrl() async throws {
        let body = try json(await SharingPlugin.invoke(
            method: "share",
            payloadJson: #"{"url":"https://example.com/a.png"}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
    }

    func testShareRejectsAnUnreadableFile() async throws {
        let body = try json(await SharingPlugin.invoke(
            method: "share",
            payloadJson: #"{"url":"file:///no/such/geeknative-sharing-file.txt"}"#
        ))
        XCTAssertEqual(body["code"] as? String, "permission_denied")
    }

    func testParseKeepsOptions() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let source = dir.appendingPathComponent("note.txt")
        try Data("hi".utf8).write(to: source)
        defer { try? FileManager.default.removeItem(at: dir) }
        let raw = #"{"url":"\#(source.absoluteString)","mime_type":"image/jpeg","uti":"public.jpeg","dialog_title":"Share image","anchor":{"x":10,"y":20,"width":30,"height":40}}"#
        let request = try XCTUnwrap(try? ShareRequest.parse(raw).get())
        XCTAssertEqual(request.mimeType, "image/jpeg")
        XCTAssertEqual(request.uti, "public.jpeg")
        XCTAssertEqual(request.dialogTitle, "Share image")
        XCTAssertEqual(request.anchor?.x, 10)
        XCTAssertEqual(request.anchor?.height, 40)
    }

    func testUtiStagesAJpegExtensionAheadOfMimeType() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let source = dir.appendingPathComponent("image.pdf")
        try Data("pdf".utf8).write(to: source)
        defer { try? FileManager.default.removeItem(at: dir) }
        let prepared = prepareShareUrl(url: source, uti: "public.jpeg", mimeType: "image/png")
        defer { if let staged = prepared.stagedDirectory { try? FileManager.default.removeItem(at: staged) } }
        XCTAssertEqual(prepared.url.lastPathComponent, "image.pdf.jpeg")
        XCTAssertTrue(FileManager.default.fileExists(atPath: prepared.url.path))
    }

    func testShareWithoutAPresenterIsUnavailable() async throws {
        let presenter = await MainActor.run { SharingHost.shared.hasPresenter }
        try XCTSkipIf(presenter, "A view controller is already on screen")
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let source = dir.appendingPathComponent("note.txt")
        try Data("hi".utf8).write(to: source)
        defer { try? FileManager.default.removeItem(at: dir) }
        let body = try json(await SharingPlugin.invoke(
            method: "share",
            payloadJson: #"{"url":"\#(source.absoluteString)"}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
        XCTAssertEqual(body["message"] as? String, "Cannot determine currently presented view controller")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
