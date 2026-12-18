import XCTest
@testable import GeeknativeSqlite

final class SqlitePluginTests: XCTestCase {
    private let schema = """
    CREATE TABLE test (id INTEGER PRIMARY KEY NOT NULL, value TEXT NOT NULL, intValue INTEGER);
    CREATE TABLE extra (id INTEGER);
    """

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await call("not_a_method", [:])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("not_a_method") == true)
    }

    func testRunBeforeOpenIsDatabaseNotOpen() async throws {
        let database = "not-open.db"
        try await reset(database)
        let body = try await call("run", ["database": database, "source": "SELECT 1", "params": []])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "database_not_open")
    }

    func testNameContainingDotDotIsInvalid() async throws {
        let body = try await call("open", ["database": "../secret.db"])
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_database_name")
    }

    func testExecRunAndGetReturnBoundRows() async throws {
        let database = "crud.db"
        try await reset(database)
        let opened = try await call("open", ["database": database])
        XCTAssertEqual(opened["ok"] as? Bool, true)
        let openedAgain = try await call("open", ["database": database])
        XCTAssertEqual(openedAgain["ok"] as? Bool, true)
        let created = try await call("exec", ["database": database, "source": schema])
        XCTAssertEqual(created["ok"] as? Bool, true)

        let inserted = try await call("run", [
            "database": database,
            "source": "INSERT INTO test (value, intValue) VALUES (?, ?)",
            "params": ["aaa", 100],
        ])
        let insertedData = try dataObject(inserted)
        XCTAssertEqual(number(insertedData["last_insert_row_id"]), 1)
        XCTAssertEqual(number(insertedData["changes"]), 1)

        let first = try dataObject(try await call("get_first", [
            "database": database,
            "source": "SELECT value, intValue FROM test WHERE value = ?",
            "params": ["aaa"],
        ]))
        XCTAssertEqual(first["value"] as? String, "aaa")
        XCTAssertEqual(number(first["intValue"]), 100)

        let named = try await call("run", [
            "database": database,
            "source": "INSERT INTO test (value, intValue) VALUES ($value, $intValue)",
            "params": ["$value": "bbb", "$intValue": 200],
        ])
        XCTAssertEqual(number(try dataObject(named)["changes"]), 1)

        let rows = try dataRows(try await call("get_all", [
            "database": database,
            "source": "SELECT value, intValue FROM test ORDER BY id",
            "params": [],
        ]))
        XCTAssertEqual(rows.count, 2)
        XCTAssertEqual(rows[0]["value"] as? String, "aaa")
        XCTAssertEqual(number(rows[0]["intValue"]), 100)
        XCTAssertEqual(rows[1]["value"] as? String, "bbb")
        XCTAssertEqual(number(rows[1]["intValue"]), 200)
        try await reset(database)
    }

    func testRollbackDropsTheInsertAndCommitKeepsIt() async throws {
        let database = "tx.db"
        try await reset(database)
        _ = try await call("open", ["database": database])
        _ = try await call("exec", ["database": database, "source": schema])

        _ = try await call("begin", ["database": database])
        _ = try await call("run", [
            "database": database,
            "source": "INSERT INTO test (value, intValue) VALUES (?, ?)",
            "params": ["temp", 1],
        ])
        _ = try await call("rollback", ["database": database])
        let rolled = try dataRows(try await call("get_all", [
            "database": database,
            "source": "SELECT value FROM test",
            "params": [],
        ]))
        XCTAssertEqual(rolled.count, 0)

        _ = try await call("begin", ["database": database])
        _ = try await call("run", [
            "database": database,
            "source": "INSERT INTO test (value, intValue) VALUES (?, ?)",
            "params": ["kept", 2],
        ])
        _ = try await call("commit", ["database": database])
        let kept = try dataRows(try await call("get_all", [
            "database": database,
            "source": "SELECT value FROM test",
            "params": [],
        ]))
        XCTAssertEqual(kept.count, 1)
        XCTAssertEqual(kept[0]["value"] as? String, "kept")
        try await reset(database)
    }

    func testPrepareExecuteAndFinalizeReuseAStatement() async throws {
        let database = "stmt.db"
        try await reset(database)
        _ = try await call("open", ["database": database])
        _ = try await call("exec", ["database": database, "source": schema])
        let prepared = try dataObject(try await call("prepare", [
            "database": database,
            "source": "INSERT INTO test (value, intValue) VALUES (?, ?)",
        ]))
        let id = try XCTUnwrap(prepared["statement"] as? String)
        let first = try dataObject(try await call("execute", ["statement": id, "params": ["p1", 1]]))
        let second = try dataObject(try await call("execute", ["statement": id, "params": ["p2", 2]]))
        XCTAssertEqual(number(first["changes"]), 1)
        XCTAssertEqual(number(second["last_insert_row_id"]), (number(first["last_insert_row_id"]) ?? 0) + 1)
        let finalized = try await call("finalize", ["statement": id])
        XCTAssertEqual(finalized["ok"] as? Bool, true)
        let rows = try dataRows(try await call("get_all", [
            "database": database,
            "source": "SELECT value FROM test ORDER BY id",
            "params": [],
        ]))
        XCTAssertEqual(rows[0]["value"] as? String, "p1")
        XCTAssertEqual(rows[1]["value"] as? String, "p2")
        try await reset(database)
    }

    func testCloseKeepsTheFileAndDeleteDatabaseRemovesIt() async throws {
        let database = "persist.db"
        try await reset(database)
        _ = try await call("open", ["database": database])
        _ = try await call("exec", ["database": database, "source": schema])
        _ = try await call("run", [
            "database": database,
            "source": "INSERT INTO test (value, intValue) VALUES (?, ?)",
            "params": ["aaa", 100],
        ])
        let closed = try await call("close", ["database": database])
        XCTAssertEqual(closed["ok"] as? Bool, true)
        let reopened = try await call("open", ["database": database])
        XCTAssertEqual(reopened["ok"] as? Bool, true)
        let row = try dataObject(try await call("get_first", [
            "database": database,
            "source": "SELECT value FROM test",
            "params": [],
        ]))
        XCTAssertEqual(row["value"] as? String, "aaa")

        let deleted = try await call("delete_database", ["database": database])
        XCTAssertEqual(deleted["ok"] as? Bool, true)
        let empty = try await call("open", ["database": database])
        XCTAssertEqual(empty["ok"] as? Bool, true)
        let gone = try await call("get_first", [
            "database": database,
            "source": "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'test'",
            "params": [],
        ])
        XCTAssertTrue(gone["data"] is NSNull)
        try await reset(database)
    }

    private func call(_ method: String, _ payload: [String: Any]) async throws -> [String: Any] {
        let data = try JSONSerialization.data(withJSONObject: payload)
        let json = try XCTUnwrap(String(data: data, encoding: .utf8))
        let raw = await SqlitePlugin.invoke(method: method, payloadJson: json)
        let body = try JSONSerialization.jsonObject(with: Data(raw.utf8))
        return try XCTUnwrap(body as? [String: Any])
    }

    private func reset(_ database: String) async throws {
        let body = try await call("delete_database", ["database": database])
        XCTAssertEqual(body["ok"] as? Bool, true, body["message"] as? String ?? "")
    }

    private func dataObject(_ body: [String: Any]) throws -> [String: Any] {
        try XCTUnwrap(body["data"] as? [String: Any])
    }

    private func dataRows(_ body: [String: Any]) throws -> [[String: Any]] {
        try XCTUnwrap(body["data"] as? [[String: Any]])
    }

    private func number(_ value: Any?) -> Int? {
        (value as? NSNumber)?.intValue
    }
}
