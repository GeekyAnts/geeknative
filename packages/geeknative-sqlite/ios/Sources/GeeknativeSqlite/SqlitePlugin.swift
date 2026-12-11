import Foundation
import SQLite3

/// Host plugin for `geeknative_sqlite`. One `invoke` entry, same JSON envelope as a native module.
public enum SqlitePlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        SqliteHost.shared.invoke(method: method, payloadJson: payloadJson)
    }
}

private let sqliteTransient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

private struct SqliteCallError: Error {
    var code: String
    var message: String
}

private enum Bind {
    case null
    case int(Int64)
    case real(Double)
    case text(String)
    case blob(Data)
}

private enum Params {
    case list([Bind])
    case named([String: Bind])
}

private struct Prepared {
    var database: String
    var handle: OpaquePointer
}

private final class SqliteHost: @unchecked Sendable {
    static let shared = SqliteHost()
    private let lock = NSLock()
    private var databases: [String: OpaquePointer] = [:]
    private var statements: [String: Prepared] = [:]
    private var nextStatement: Int64 = 0

    func invoke(method: String, payloadJson: String) -> String {
        lock.lock()
        defer { lock.unlock() }
        do {
            switch method {
            case "open":
                let payload = try parse(payloadJson)
                try open(name: try databaseName(payload))
                return envelope(ok: nil)
            case "close":
                let payload = try parse(payloadJson)
                try close(name: try databaseName(payload))
                return envelope(ok: nil)
            case "delete_database":
                let payload = try parse(payloadJson)
                try delete(name: try databaseName(payload))
                return envelope(ok: nil)
            case "exec":
                let payload = try parse(payloadJson)
                let db = try database(try databaseName(payload))
                try exec(db, source(payload))
                return envelope(ok: nil)
            case "run":
                let payload = try parse(payloadJson)
                let db = try database(try databaseName(payload))
                return envelope(ok: try run(db, sql: source(payload), params: params(payload)))
            case "get_first":
                let payload = try parse(payloadJson)
                let db = try database(try databaseName(payload))
                let rows = try query(db, sql: source(payload), params: params(payload))
                if let row = rows.first {
                    return envelope(ok: row)
                }
                return envelope(ok: nil)
            case "get_all":
                let payload = try parse(payloadJson)
                let db = try database(try databaseName(payload))
                return envelope(ok: try query(db, sql: source(payload), params: params(payload)))
            case "prepare":
                let payload = try parse(payloadJson)
                let name = try databaseName(payload)
                let db = try database(name)
                return envelope(ok: try prepareStored(name: name, db: db, sql: source(payload)))
            case "execute":
                let payload = try parse(payloadJson)
                return envelope(ok: try execute(id: statementId(payload), params: params(payload)))
            case "finalize":
                let payload = try parse(payloadJson)
                try finalize(id: statementId(payload))
                return envelope(ok: nil)
            case "begin":
                let payload = try parse(payloadJson)
                try exec(try database(try databaseName(payload)), "BEGIN IMMEDIATE")
                return envelope(ok: nil)
            case "commit":
                let payload = try parse(payloadJson)
                try exec(try database(try databaseName(payload)), "COMMIT")
                return envelope(ok: nil)
            case "rollback":
                let payload = try parse(payloadJson)
                try exec(try database(try databaseName(payload)), "ROLLBACK")
                return envelope(ok: nil)
            default:
                return envelope(error: "method_not_found", message: "Unknown sqlite method '\(method)'")
            }
        } catch let error as SqliteCallError {
            return envelope(error: error.code, message: error.message)
        } catch {
            return envelope(error: "sqlite_error", message: error.localizedDescription)
        }
    }

    private func open(name: String) throws {
        if databases[name] != nil { return }
        let url = try databaseURL(name)
        var handle: OpaquePointer?
        let flags = SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE | SQLITE_OPEN_FULLMUTEX
        let rc = sqlite3_open_v2(url.path, &handle, flags, nil)
        guard rc == SQLITE_OK, let handle else {
            let message = handle.map { String(cString: sqlite3_errmsg($0)) } ?? "unable to open database"
            if let handle { sqlite3_close(handle) }
            throw SqliteCallError(code: "sqlite_error", message: message)
        }
        sqlite3_busy_timeout(handle, 5000)
        databases[name] = handle
    }

    private func database(_ name: String) throws -> OpaquePointer {
        guard let db = databases[name] else {
            throw SqliteCallError(code: "database_not_open", message: "Database '\(name)' is not open")
        }
        return db
    }

    private func close(name: String) throws {
        guard let db = databases.removeValue(forKey: name) else {
            throw SqliteCallError(code: "database_not_open", message: "Database '\(name)' is not open")
        }
        finalizeStatements(database: name)
        sqlite3_close(db)
    }

    private func delete(name: String) throws {
        if databases[name] != nil { try close(name: name) }
        let path = try databaseURL(name).path
        for suffix in ["", "-wal", "-shm", "-journal"] {
            try? FileManager.default.removeItem(atPath: path + suffix)
        }
    }

    private func databaseURL(_ name: String) throws -> URL {
        let base = try FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        let dir = base.appendingPathComponent("geeknative-sqlite", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(name, isDirectory: false)
    }

    private func exec(_ db: OpaquePointer, _ sql: String) throws {
        if sql.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return }
        var errMsg: UnsafeMutablePointer<CChar>?
        let rc = sqlite3_exec(db, sql, nil, nil, &errMsg)
        if rc != SQLITE_OK {
            let message = errMsg.map { String(cString: $0) } ?? String(cString: sqlite3_errmsg(db))
            sqlite3_free(errMsg)
            throw SqliteCallError(code: "sqlite_error", message: message)
        }
    }

    private func run(_ db: OpaquePointer, sql: String, params: Params) throws -> [String: Any] {
        let stmt = try prepare(db, sql)
        defer { sqlite3_finalize(stmt) }
        try bind(db, stmt, params)
        _ = try stepAll(db, stmt)
        return meta(db)
    }

    private func query(_ db: OpaquePointer, sql: String, params: Params) throws -> [[String: Any]] {
        let stmt = try prepare(db, sql)
        defer { sqlite3_finalize(stmt) }
        try bind(db, stmt, params)
        return try stepAll(db, stmt)
    }

    private func prepareStored(name: String, db: OpaquePointer, sql: String) throws -> [String: Any] {
        let stmt = try prepare(db, sql)
        nextStatement += 1
        let id = "s\(nextStatement)"
        statements[id] = Prepared(database: name, handle: stmt)
        return ["statement": id]
    }

    private func execute(id: String, params: Params) throws -> [String: Any] {
        guard let prepared = statements[id], databases[prepared.database] != nil else {
            throw SqliteCallError(code: "sqlite_error", message: "Unknown statement '\(id)'")
        }
        guard let db = databases[prepared.database] else {
            throw SqliteCallError(code: "database_not_open", message: "Database '\(prepared.database)' is not open")
        }
        sqlite3_reset(prepared.handle)
        sqlite3_clear_bindings(prepared.handle)
        try bind(db, prepared.handle, params)
        let rows = try stepAll(db, prepared.handle)
        var result = meta(db)
        result["rows"] = rows
        return result
    }

    private func finalize(id: String) throws {
        guard let prepared = statements.removeValue(forKey: id) else {
            throw SqliteCallError(code: "sqlite_error", message: "Unknown statement '\(id)'")
        }
        sqlite3_finalize(prepared.handle)
    }

    private func finalizeStatements(database name: String) {
        let ids = statements.filter { $0.value.database == name }.map(\.key)
        for id in ids {
            if let prepared = statements.removeValue(forKey: id) {
                sqlite3_finalize(prepared.handle)
            }
        }
    }

    private func prepare(_ db: OpaquePointer, _ sql: String) throws -> OpaquePointer {
        var stmt: OpaquePointer?
        var tail: UnsafePointer<CChar>?
        let rc = sqlite3_prepare_v2(db, sql, -1, &stmt, &tail)
        guard rc == SQLITE_OK, let stmt else {
            throw SqliteCallError(code: "sqlite_error", message: String(cString: sqlite3_errmsg(db)))
        }
        if let tail {
            let rest = String(cString: tail).trimmingCharacters(in: .whitespacesAndNewlines)
            if !rest.isEmpty {
                sqlite3_finalize(stmt)
                throw SqliteCallError(code: "sqlite_error", message: "expected one SQL statement")
            }
        }
        return stmt
    }

    private func stepAll(_ db: OpaquePointer, _ stmt: OpaquePointer) throws -> [[String: Any]] {
        var rows: [[String: Any]] = []
        while true {
            let rc = sqlite3_step(stmt)
            if rc == SQLITE_ROW {
                rows.append(readRow(stmt))
            } else if rc == SQLITE_DONE {
                return rows
            } else {
                throw SqliteCallError(code: "sqlite_error", message: String(cString: sqlite3_errmsg(db)))
            }
        }
    }

    private func readRow(_ stmt: OpaquePointer) -> [String: Any] {
        var row: [String: Any] = [:]
        let count = sqlite3_column_count(stmt)
        for index in 0..<count {
            let name = String(cString: sqlite3_column_name(stmt, index))
            switch sqlite3_column_type(stmt, index) {
            case SQLITE_NULL:
                row[name] = NSNull()
            case SQLITE_INTEGER:
                row[name] = NSNumber(value: sqlite3_column_int64(stmt, index))
            case SQLITE_FLOAT:
                row[name] = NSNumber(value: sqlite3_column_double(stmt, index))
            case SQLITE_TEXT:
                if let text = sqlite3_column_text(stmt, index) {
                    row[name] = String(cString: text)
                } else {
                    row[name] = ""
                }
            case SQLITE_BLOB:
                let count = Int(sqlite3_column_bytes(stmt, index))
                let base64: String
                if let pointer = sqlite3_column_blob(stmt, index), count > 0 {
                    base64 = Data(bytes: pointer, count: count).base64EncodedString()
                } else {
                    base64 = ""
                }
                row[name] = ["type": "blob", "base64": base64]
            default:
                row[name] = NSNull()
            }
        }
        return row
    }

    private func meta(_ db: OpaquePointer) -> [String: Any] {
        [
            "last_insert_row_id": NSNumber(value: sqlite3_last_insert_rowid(db)),
            "changes": NSNumber(value: sqlite3_changes64(db)),
        ]
    }

    private func bind(_ db: OpaquePointer, _ stmt: OpaquePointer, _ params: Params) throws {
        switch params {
        case .list(let values):
            for (offset, value) in values.enumerated() {
                try bindOne(db, stmt, index: Int32(offset + 1), value: value)
            }
        case .named(let values):
            let count = Int(sqlite3_bind_parameter_count(stmt))
            if count > 0 {
                for index in 1...count {
                    guard let namePtr = sqlite3_bind_parameter_name(stmt, Int32(index)) else { continue }
                    let name = String(cString: namePtr)
                    guard let value = values[name] else {
                        throw SqliteCallError(code: "sqlite_error", message: "missing parameter \(name)")
                    }
                    try bindOne(db, stmt, index: Int32(index), value: value)
                }
            }
        }
    }

    private func bindOne(_ db: OpaquePointer, _ stmt: OpaquePointer, index: Int32, value: Bind) throws {
        let rc: Int32
        switch value {
        case .null:
            rc = sqlite3_bind_null(stmt, index)
        case .int(let number):
            rc = sqlite3_bind_int64(stmt, index, number)
        case .real(let number):
            rc = sqlite3_bind_double(stmt, index, number)
        case .text(let text):
            rc = text.withCString { sqlite3_bind_text(stmt, index, $0, -1, sqliteTransient) }
        case .blob(let data):
            rc = data.withUnsafeBytes { raw in
                sqlite3_bind_blob(stmt, index, raw.baseAddress, Int32(data.count), sqliteTransient)
            }
        }
        if rc != SQLITE_OK {
            throw SqliteCallError(code: "sqlite_error", message: String(cString: sqlite3_errmsg(db)))
        }
    }

    private func parse(_ payloadJson: String) throws -> [String: Any] {
        guard let data = payloadJson.data(using: .utf8) else {
            throw SqliteCallError(code: "sqlite_error", message: "payload is not JSON")
        }
        let raw: Any
        do {
            raw = try JSONSerialization.jsonObject(with: data)
        } catch {
            throw SqliteCallError(code: "sqlite_error", message: "payload is not JSON")
        }
        guard let object = raw as? [String: Any] else {
            throw SqliteCallError(code: "sqlite_error", message: "payload must be an object")
        }
        return object
    }

    private func databaseName(_ payload: [String: Any]) throws -> String {
        guard let name = payload["database"] as? String, validName(name) else {
            let shown = payload["database"].map { String(describing: $0) } ?? "missing"
            throw SqliteCallError(code: "invalid_database_name", message: "Invalid database name '\(shown)'")
        }
        return name
    }

    private func validName(_ name: String) -> Bool {
        !name.isEmpty && name != "." && !name.contains("/") && !name.contains("\\") && !name.contains("..") && !name.contains("\0")
    }

    private func source(_ payload: [String: Any]) throws -> String {
        guard let sql = payload["source"] as? String else {
            throw SqliteCallError(code: "sqlite_error", message: "source must be a string")
        }
        return sql
    }

    private func statementId(_ payload: [String: Any]) throws -> String {
        guard let id = payload["statement"] as? String, !id.isEmpty else {
            throw SqliteCallError(code: "sqlite_error", message: "statement must be a string")
        }
        return id
    }

    private func params(_ payload: [String: Any]) throws -> Params {
        guard let raw = payload["params"], !(raw is NSNull) else { return .list([]) }
        if let list = raw as? [Any] {
            return .list(try list.map(bindValue))
        }
        if let object = raw as? [String: Any] {
            var named: [String: Bind] = [:]
            for (key, value) in object {
                named[key] = try bindValue(value)
            }
            return .named(named)
        }
        throw SqliteCallError(code: "sqlite_error", message: "params must be an array or an object")
    }

    private func bindValue(_ value: Any) throws -> Bind {
        if value is NSNull { return .null }
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() {
                return .int(number.boolValue ? 1 : 0)
            }
            if CFNumberIsFloatType(number) {
                return .real(number.doubleValue)
            }
            return .int(number.int64Value)
        }
        if let text = value as? String { return .text(text) }
        if let object = value as? [String: Any],
           object["type"] as? String == "blob",
           let base64 = object["base64"] as? String {
            guard let data = Data(base64Encoded: base64) else {
                throw SqliteCallError(code: "sqlite_error", message: "blob base64 is invalid")
            }
            return .blob(data)
        }
        throw SqliteCallError(code: "sqlite_error", message: "unsupported bind value")
    }

    private func envelope(ok data: Any?) -> String {
        json(["ok": true, "data": data ?? NSNull()])
    }

    private func envelope(error code: String, message: String) -> String {
        json(["ok": false, "code": code, "message": message])
    }

    private func json(_ body: [String: Any]) -> String {
        guard JSONSerialization.isValidJSONObject(body),
              let data = try? JSONSerialization.data(withJSONObject: body),
              let text = String(data: data, encoding: .utf8) else {
            return #"{"ok":false,"code":"sqlite_error","message":"Could not encode the response"}"#
        }
        return text
    }
}
