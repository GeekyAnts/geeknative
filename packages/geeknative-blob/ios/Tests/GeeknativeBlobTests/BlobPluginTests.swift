import XCTest
@testable import GeeknativeBlob

final class BlobPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await BlobPlugin.invoke(method: "watch", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("watch") == true)
    }

    func testOmittedPartsMakeAnEmptyBlob() async throws {
        try await withBlob([:]) { blob in
            XCTAssertEqual(blob["size"] as? Int, 0)
            XCTAssertEqual(blob["mime_type"] as? String, "")
        }
    }

    func testNullPartsAndANonArrayAreTypeErrors() async throws {
        let missing = try await call("create", ["parts": NSNull()])
        XCTAssertEqual(missing["ok"] as? Bool, false)
        XCTAssertEqual(missing["code"] as? String, "type_error")
        let object = try await call("create", ["parts": ["text": "Hi"]])
        XCTAssertEqual(object["ok"] as? Bool, false)
        XCTAssertEqual(object["code"] as? String, "type_error")
    }

    func testATextPartIsUtf8AndTheTypeIsLowercased() async throws {
        try await withBlob(["parts": [["text": "Hi"]], "type": "Text/Plain", "endings": "transparent"]) { blob in
            XCTAssertEqual(blob["size"] as? Int, 2)
            XCTAssertEqual(blob["mime_type"] as? String, "text/plain")
            let id = try XCTUnwrap(blob["id"] as? String)
            let reading = try await self.text(id)
            let encoded = try await self.bytes(id)
            XCTAssertEqual(reading, "Hi")
            XCTAssertEqual(encoded, "SGk=")
        }
    }

    func testATypeWithAControlCharacterOrANonAsciiCharacterIsEmpty() async throws {
        try await withBlob(["parts": [["text": "Hi"]], "type": "text/plain\n"]) { blob in
            XCTAssertEqual(blob["mime_type"] as? String, "")
        }
        try await withBlob(["parts": [Any](), "type": "café"]) { blob in
            XCTAssertEqual(blob["mime_type"] as? String, "")
        }
    }

    func testNativeEndingsTurnCrAndCrlfIntoLf() async throws {
        try await withBlob(["parts": [["text": "a\r\nb\rc"]], "endings": "native"]) { blob in
            let id = try XCTUnwrap(blob["id"] as? String)
            let reading = try await self.text(id)
            XCTAssertEqual(reading, "a\nb\nc")
            XCTAssertEqual(blob["size"] as? Int, 5)
        }
    }

    func testTransparentEndingsKeepCr() async throws {
        try await withBlob(["parts": [["text": "a\r\nb"]], "endings": "transparent"]) { blob in
            let id = try XCTUnwrap(blob["id"] as? String)
            let reading = try await self.text(id)
            XCTAssertEqual(reading, "a\r\nb")
        }
    }

    func testABadEndingsValueIsATypeError() async throws {
        let body = try await call("create", ["parts": [Any](), "endings": "crlf"])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "type_error")
        let message = try XCTUnwrap(body["message"] as? String)
        XCTAssertTrue(message.contains("crlf"))
        XCTAssertTrue(message.contains("native"))
    }

    func testTextBytesAndANestedBlobConcatenate() async throws {
        try await withBlob(["parts": [["text": "C"]]]) { nested in
            let nestedId = try XCTUnwrap(nested["id"] as? String)
            try await self.withBlob([
                "parts": [["text": "A"], ["base64": "Qg=="], ["blob": nestedId]],
                "endings": "transparent",
            ]) { blob in
                XCTAssertEqual(blob["size"] as? Int, 3)
                let id = try XCTUnwrap(blob["id"] as? String)
                let reading = try await self.text(id)
                XCTAssertEqual(reading, "ABC")
            }
        }
    }

    func testSliceUsesRelativeIndexesAndANormalizedType() async throws {
        try await withBlob(["parts": [["text": "Hello"]], "type": "text/plain"]) { blob in
            let id = try XCTUnwrap(blob["id"] as? String)
            let middle = try await self.sliced(id, ["start": 0, "end": 4, "type": "Text/HTML"])
            XCTAssertEqual(middle["mime_type"] as? String, "text/html")
            let middleText = try await self.text(try XCTUnwrap(middle["id"] as? String))
            XCTAssertEqual(middleText, "Hell")
            let tail = try await self.sliced(id, ["start": -2])
            XCTAssertEqual(tail["mime_type"] as? String, "")
            let tailText = try await self.text(try XCTUnwrap(tail["id"] as? String))
            XCTAssertEqual(tailText, "lo")
            let empty = try await self.sliced(id, ["start": 4, "end": 1])
            XCTAssertEqual(empty["size"] as? Int, 0)
            let emptyText = try await self.text(try XCTUnwrap(empty["id"] as? String))
            XCTAssertEqual(emptyText, "")
            let original = try await self.text(id)
            XCTAssertEqual(original, "Hello")
            await self.release(try XCTUnwrap(middle["id"] as? String))
            await self.release(try XCTUnwrap(tail["id"] as? String))
            await self.release(try XCTUnwrap(empty["id"] as? String))
        }
    }

    func testInvalidUtf8BecomesTheReplacementCharacter() async throws {
        try await withBlob(["parts": [["base64": "/w=="]]]) { blob in
            let id = try XCTUnwrap(blob["id"] as? String)
            let reading = try await self.text(id)
            XCTAssertEqual(reading, "\u{FFFD}")
        }
    }

    func testBadBase64AndAMissingNestedBlobFailBeforeStoring() async throws {
        let bad = try await call("create", ["parts": [["base64": "!!!!"]]])
        XCTAssertEqual(bad["ok"] as? Bool, false)
        XCTAssertEqual(bad["code"] as? String, "invalid_argument")
        let missing = try await call("create", ["parts": [["blob": "missing"]]])
        XCTAssertEqual(missing["ok"] as? Bool, false)
        XCTAssertEqual(missing["code"] as? String, "not_found")
    }

    func testReleaseThenTextOrSliceIsNotFound() async throws {
        let created = try await call("create", ["parts": [["text": "Hi"]]])
        let data = try XCTUnwrap(created["data"] as? [String: Any])
        let id = try XCTUnwrap(data["id"] as? String)
        await release(id)
        let again = try await call("text", ["id": id])
        XCTAssertEqual(again["ok"] as? Bool, false)
        XCTAssertEqual(again["code"] as? String, "not_found")
        let sliced = try await call("slice", ["id": id, "start": 0])
        XCTAssertEqual(sliced["code"] as? String, "not_found")
    }

    private func withBlob(
        _ payload: [String: Any],
        _ check: ([String: Any]) async throws -> Void
    ) async throws {
        let created = try await call("create", payload)
        let blob = try XCTUnwrap(created["data"] as? [String: Any])
        let id = try XCTUnwrap(blob["id"] as? String)
        do {
            try await check(blob)
            await release(id)
        } catch {
            await release(id)
            throw error
        }
    }

    private func call(_ method: String, _ payload: [String: Any]) async throws -> [String: Any] {
        let data = try JSONSerialization.data(withJSONObject: payload)
        let raw = try XCTUnwrap(String(data: data, encoding: .utf8))
        return try json(await BlobPlugin.invoke(method: method, payloadJson: raw))
    }

    private func text(_ id: String) async throws -> String {
        let body = try await call("text", ["id": id])
        XCTAssertEqual(body["ok"] as? Bool, true)
        return try XCTUnwrap(body["data"] as? String)
    }

    private func bytes(_ id: String) async throws -> String {
        let body = try await call("bytes", ["id": id])
        XCTAssertEqual(body["ok"] as? Bool, true)
        return try XCTUnwrap(body["data"] as? String)
    }

    private func sliced(_ id: String, _ range: [String: Any]) async throws -> [String: Any] {
        var payload = range
        payload["id"] = id
        let body = try await call("slice", payload)
        XCTAssertEqual(body["ok"] as? Bool, true)
        return try XCTUnwrap(body["data"] as? [String: Any])
    }

    private func release(_ id: String) async {
        _ = await BlobPlugin.invoke(method: "release", payloadJson: #"{"id":"\#(id)"}"#)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
