import XCTest
@testable import GeeknativeFileSystem

final class FileSystemPluginTests: XCTestCase {
    override func setUp() {
        wipeTestFiles()
    }

    override func tearDown() {
        wipeTestFiles()
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await call("reboot", [:])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("reboot") == true)
    }

    func testFilesAndDirectoriesRoundTripInsideDocumentAndCache() async throws {
        let paths = try await call("get_paths", [:])
        let roots = try XCTUnwrap(paths["data"] as? [String: Any])
        let document = try XCTUnwrap(roots["document"] as? String)
        let cache = try XCTUnwrap(roots["cache"] as? String)
        let bundle = try XCTUnwrap(roots["bundle"] as? String)
        XCTAssertTrue(document.hasPrefix("file://"))
        XCTAssertTrue(cache.hasPrefix("file://"))
        XCTAssertTrue(bundle.hasPrefix("file://"))
        let space = try await call("get_disk_space", [:])
        XCTAssertEqual(space["ok"] as? Bool, true)

        let directory = document + "/suite/notes/drafts"
        let created = try await call("directory_create", ["uri": directory, "overwrite": false, "intermediates": true])
        XCTAssertEqual(created["ok"] as? Bool, true)
        let file = directory + "/hello.txt"
        let fileCreated = try await call("file_create", ["uri": file, "overwrite": false, "intermediates": false])
        XCTAssertEqual(fileCreated["ok"] as? Bool, true)
        let duplicate = try await call("file_create", ["uri": file, "overwrite": false, "intermediates": false])
        XCTAssertEqual(duplicate["code"] as? String, "already_exists")
        let wrote = try await call("file_write", ["uri": file, "text": "Hello"])
        XCTAssertEqual(wrote["ok"] as? Bool, true)
        let text = try await call("file_read_text", ["uri": file])
        XCTAssertEqual(text["data"] as? String, "Hello")

        let binary = directory + "/bin.dat"
        let binaryCreated = try await call("file_create", ["uri": binary, "overwrite": false, "intermediates": false])
        XCTAssertEqual(binaryCreated["ok"] as? Bool, true)
        let binaryWrote = try await call("file_write", ["uri": binary, "base64": "AP8K"])
        XCTAssertEqual(binaryWrote["ok"] as? Bool, true)
        let bytes = try await call("file_read_bytes", ["uri": binary])
        XCTAssertEqual(bytes["data"] as? String, "AP8K")

        let nested = document + "/suite/made/deep.txt"
        let nestedCreated = try await call("file_create", ["uri": nested, "overwrite": false, "intermediates": true])
        XCTAssertEqual(nestedCreated["ok"] as? Bool, true)

        let listed = try await call("directory_list", ["uri": directory])
        let entries = try XCTUnwrap(listed["data"] as? [[String: Any]])
        XCTAssertEqual(entries.map { $0["name"] as? String }, ["bin.dat", "hello.txt"])

        let details = try await call("file_info", ["uri": file, "md5": true])
        let info = try XCTUnwrap(details["data"] as? [String: Any])
        XCTAssertEqual(info["exists"] as? Bool, true)
        XCTAssertEqual(number(info["size"]), 5)
        XCTAssertEqual(info["md5"] as? String, "8b1a9953c4611296a827abf8c47804d7")
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(number(info["modification_time"])), 0)
        let plain = try await call("file_info", ["uri": file, "md5": false])
        XCTAssertTrue((try XCTUnwrap(plain["data"] as? [String: Any])["md5"]) is NSNull)
        let directoryAsFile = try await call("file_info", ["uri": directory])
        XCTAssertEqual(directoryAsFile["code"] as? String, "not_a_file")
        let fileAsDirectory = try await call("directory_info", ["uri": file])
        XCTAssertEqual(fileAsDirectory["code"] as? String, "not_a_directory")
        let missing = try await call("file_info", ["uri": directory + "/missing.txt"])
        XCTAssertEqual((try XCTUnwrap(missing["data"] as? [String: Any])["exists"]) as? Bool, false)

        let copied = directory + "/hello-copy.txt"
        let copiedBody = try await call("file_copy", ["from": file, "to": copied])
        XCTAssertEqual(copiedBody["ok"] as? Bool, true)
        let copiedText = try await call("file_read_text", ["uri": copied])
        XCTAssertEqual(copiedText["data"] as? String, "Hello")
        let copiedAgain = try await call("file_copy", ["from": file, "to": copied])
        XCTAssertEqual(copiedAgain["code"] as? String, "already_exists")
        let renamed = try await call("file_rename", ["uri": copied, "name": "renamed.txt"])
        XCTAssertEqual(renamed["ok"] as? Bool, true)
        let renamedText = try await call("file_read_text", ["uri": directory + "/renamed.txt"])
        XCTAssertEqual(renamedText["data"] as? String, "Hello")
        let renamedGone = try await call("file_read_text", ["uri": copied])
        XCTAssertEqual(renamedGone["code"] as? String, "not_found")

        let moved = cache + "/moved.txt"
        let movedBody = try await call("file_move", ["from": file, "to": moved])
        XCTAssertEqual(movedBody["ok"] as? Bool, true)
        let movedText = try await call("file_read_text", ["uri": moved])
        XCTAssertEqual(movedText["data"] as? String, "Hello")
        let movedGone = try await call("file_read_text", ["uri": file])
        XCTAssertEqual(movedGone["code"] as? String, "not_found")

        let folder = document + "/suite/folder"
        let folderCreated = try await call("directory_create", ["uri": folder, "overwrite": false, "intermediates": true])
        XCTAssertEqual(folderCreated["ok"] as? Bool, true)
        let inside = folder + "/inside.txt"
        let insideCreated = try await call("file_create", ["uri": inside, "overwrite": false, "intermediates": false])
        XCTAssertEqual(insideCreated["ok"] as? Bool, true)
        let insideWrote = try await call("file_write", ["uri": inside, "text": "inside"])
        XCTAssertEqual(insideWrote["ok"] as? Bool, true)
        let folderCopy = document + "/suite/folder-copy"
        let folderCopied = try await call("directory_copy", ["from": folder, "to": folderCopy])
        XCTAssertEqual(folderCopied["ok"] as? Bool, true)
        let insideCopy = try await call("file_read_text", ["uri": folderCopy + "/inside.txt"])
        XCTAssertEqual(insideCopy["data"] as? String, "inside")
        let deleted = try await call("directory_delete", ["uri": folder])
        XCTAssertEqual(deleted["ok"] as? Bool, true)
        let deletedList = try await call("directory_list", ["uri": folder])
        XCTAssertEqual(deletedList["code"] as? String, "not_found")
        let copyRemains = try await call("file_read_text", ["uri": folderCopy + "/inside.txt"])
        XCTAssertEqual(copyRemains["data"] as? String, "inside")

        let missingDelete = try await call("file_delete", ["uri": directory + "/missing.txt"])
        XCTAssertEqual(missingDelete["code"] as? String, "not_found")
        let deleteDirectory = try await call("file_delete", ["uri": directory])
        XCTAssertEqual(deleteDirectory["code"] as? String, "not_a_file")
        let escaped = try await call("file_create", ["uri": document + "/../../outside.txt", "overwrite": false, "intermediates": true])
        XCTAssertEqual(escaped["code"] as? String, "path_escapes_root")
        let bundleWrite = try await call("file_create", ["uri": bundle + "/outside.txt", "overwrite": false, "intermediates": false])
        XCTAssertEqual(bundleWrite["code"] as? String, "read_only")
    }

    private func call(_ method: String, _ payload: [String: Any]) async throws -> [String: Any] {
        let data = try JSONSerialization.data(withJSONObject: payload)
        let raw = try XCTUnwrap(String(data: data, encoding: .utf8))
        return try json(await FileSystemPlugin.invoke(method: method, payloadJson: raw))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }

    private func wipeTestFiles() {
        let files = FileManager.default
        if let document = files.urls(for: .documentDirectory, in: .userDomainMask).first {
            try? files.removeItem(at: document.appendingPathComponent("suite"))
        }
        if let cache = files.urls(for: .cachesDirectory, in: .userDomainMask).first {
            try? files.removeItem(at: cache.appendingPathComponent("moved.txt"))
        }
    }
}
