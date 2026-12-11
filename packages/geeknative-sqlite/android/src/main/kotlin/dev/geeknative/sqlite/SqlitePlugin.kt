package dev.geeknative.sqlite

import android.content.Context
import android.database.Cursor
import android.database.SQLException
import android.database.sqlite.SQLiteCursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteProgram
import android.database.sqlite.SQLiteStatement
import android.util.Base64
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Host plugin for `geeknative_sqlite`. One `invoke` entry, same JSON envelope as a native module.
 */
object SqlitePlugin {
    private val databases = LinkedHashMap<String, SQLiteDatabase>()
    private val statements = LinkedHashMap<String, Prepared>()
    private var nextStatement = 0L
    private val gate = Any()

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return synchronized(gate) {
            try {
                when (method) {
                    "open" -> {
                        val payload = parse(payloadJson)
                        open(context, databaseName(payload))
                        ok(null)
                    }
                    "close" -> {
                        val payload = parse(payloadJson)
                        close(databaseName(payload))
                        ok(null)
                    }
                    "delete_database" -> {
                        val payload = parse(payloadJson)
                        delete(context, databaseName(payload))
                        ok(null)
                    }
                    "exec" -> {
                        val payload = parse(payloadJson)
                        exec(database(databaseName(payload)), source(payload))
                        ok(null)
                    }
                    "run" -> {
                        val payload = parse(payloadJson)
                        val sql = source(payload)
                        val db = database(databaseName(payload))
                        runSql(db, sql, binds(sql, payload))
                        ok(meta(db))
                    }
                    "get_first" -> {
                        val payload = parse(payloadJson)
                        val sql = source(payload)
                        val rows = queryRows(database(databaseName(payload)), sql, binds(sql, payload))
                        ok(if (rows.length() == 0) null else rows.getJSONObject(0))
                    }
                    "get_all" -> {
                        val payload = parse(payloadJson)
                        val sql = source(payload)
                        ok(queryRows(database(databaseName(payload)), sql, binds(sql, payload)))
                    }
                    "prepare" -> {
                        val payload = parse(payloadJson)
                        val name = databaseName(payload)
                        ok(prepare(name, database(name), source(payload)))
                    }
                    "execute" -> {
                        val payload = parse(payloadJson)
                        ok(execute(statementId(payload), payload))
                    }
                    "finalize" -> {
                        val payload = parse(payloadJson)
                        finalize(statementId(payload))
                        ok(null)
                    }
                    "begin" -> {
                        val payload = parse(payloadJson)
                        begin(database(databaseName(payload)))
                        ok(null)
                    }
                    "commit" -> {
                        val payload = parse(payloadJson)
                        commit(database(databaseName(payload)))
                        ok(null)
                    }
                    "rollback" -> {
                        val payload = parse(payloadJson)
                        rollback(database(databaseName(payload)))
                        ok(null)
                    }
                    else -> err("method_not_found", "Unknown sqlite method '$method'")
                }
            } catch (error: SqliteCallException) {
                err(error.code, error.message ?: "SQLite error")
            } catch (error: JSONException) {
                err("sqlite_error", error.message ?: "payload is not JSON")
            } catch (error: SQLException) {
                err("sqlite_error", error.message ?: "SQLite error")
            }
        }
    }

    private fun open(context: Context, name: String) {
        if (databases.containsKey(name)) return
        val file = context.getDatabasePath(name)
        file.parentFile?.mkdirs()
        databases[name] = SQLiteDatabase.openOrCreateDatabase(file, null)
    }

    private fun database(name: String): SQLiteDatabase {
        return databases[name] ?: throw SqliteCallException("database_not_open", "Database '$name' is not open")
    }

    private fun close(name: String) {
        val db = databases.remove(name) ?: throw SqliteCallException("database_not_open", "Database '$name' is not open")
        finalizeFor(name)
        // endTransaction rolls back when setTransactionSuccessful was not called.
        if (db.inTransaction()) db.endTransaction()
        db.close()
    }

    private fun delete(context: Context, name: String) {
        if (databases.containsKey(name)) close(name)
        context.deleteDatabase(name)
    }

    private fun exec(db: SQLiteDatabase, source: String) {
        for (statement in splitSql(source)) {
            if (kindOf(statement) == Kind.QUERY) {
                select(db, statement, emptyList()).use { cursor -> while (cursor.moveToNext()) Unit }
            } else {
                db.execSQL(statement)
            }
        }
    }

    private fun runSql(db: SQLiteDatabase, sql: String, params: List<BindValue>) {
        when (kindOf(sql)) {
            Kind.QUERY -> select(db, sql, params).use { cursor -> while (cursor.moveToNext()) Unit }
            Kind.INSERT -> write(db, sql, params, insert = true)
            Kind.WRITE -> write(db, sql, params, insert = false)
        }
    }

    private fun write(db: SQLiteDatabase, sql: String, params: List<BindValue>, insert: Boolean) {
        val statement = db.compileStatement(sql)
        try {
            bindProgram(statement, params)
            if (insert) statement.executeInsert() else statement.executeUpdateDelete()
        } finally {
            statement.close()
        }
    }

    private fun queryRows(db: SQLiteDatabase, sql: String, params: List<BindValue>): JSONArray {
        return select(db, sql, params).use { cursorRows(it) }
    }

    private fun prepare(name: String, db: SQLiteDatabase, sql: String): JSONObject {
        val kind = kindOf(sql)
        val statement = if (kind == Kind.QUERY) null else db.compileStatement(sql)
        nextStatement += 1
        val id = "s$nextStatement"
        statements[id] = Prepared(name, sql, kind, statement)
        return JSONObject().put("statement", id)
    }

    private fun execute(id: String, payload: JSONObject): JSONObject {
        val prepared = statements[id] ?: throw SqliteCallException("sqlite_error", "Unknown statement '$id'")
        val db = databases[prepared.database] ?: throw SqliteCallException("sqlite_error", "Unknown statement '$id'")
        val params = binds(prepared.sql, payload)
        val rows = JSONArray()
        when (prepared.kind) {
            Kind.QUERY -> {
                val queried = queryRows(db, prepared.sql, params)
                for (index in 0 until queried.length()) rows.put(queried.getJSONObject(index))
            }
            Kind.INSERT, Kind.WRITE -> {
                val statement = prepared.statement ?: db.compileStatement(prepared.sql)
                statement.clearBindings()
                bindProgram(statement, params)
                if (prepared.kind == Kind.INSERT) statement.executeInsert() else statement.executeUpdateDelete()
            }
        }
        return meta(db, rows)
    }

    private fun finalize(id: String) {
        val prepared = statements.remove(id) ?: throw SqliteCallException("sqlite_error", "Unknown statement '$id'")
        prepared.statement?.close()
    }

    private fun finalizeFor(name: String) {
        val ids = statements.filterValues { it.database == name }.keys.toList()
        for (id in ids) {
            statements.remove(id)?.statement?.close()
        }
    }

    /**
     * SQLiteDatabase keeps its own session transaction. A raw BEGIN is easy for the session
     * to commit out from under the caller, so these map onto the framework transaction API.
     * beginTransactionNonExclusive is BEGIN IMMEDIATE.
     */
    private fun begin(db: SQLiteDatabase) {
        if (db.inTransaction()) {
            throw SqliteCallException("sqlite_error", "cannot start a transaction within a transaction")
        }
        db.beginTransactionNonExclusive()
    }

    private fun commit(db: SQLiteDatabase) {
        if (!db.inTransaction()) {
            throw SqliteCallException("sqlite_error", "cannot commit - no transaction is active")
        }
        db.setTransactionSuccessful()
        db.endTransaction()
    }

    private fun rollback(db: SQLiteDatabase) {
        if (!db.inTransaction()) {
            throw SqliteCallException("sqlite_error", "cannot rollback - no transaction is active")
        }
        db.endTransaction()
    }

    private fun select(db: SQLiteDatabase, sql: String, params: List<BindValue>): Cursor {
        if (params.any { it is BindValue.Blob }) {
            return db.rawQueryWithFactory({ _, driver, editTable, query ->
                bindProgram(query, params)
                SQLiteCursor(driver, editTable, query)
            }, sql, emptyArray<String>(), "")
        }
        if (params.isEmpty()) return db.rawQuery(sql, null)
        @Suppress("UNCHECKED_CAST")
        val args = params.map { stringArg(it) }.toTypedArray() as Array<String>
        return db.rawQuery(sql, args)
    }

    private fun bindProgram(program: SQLiteProgram, params: List<BindValue>) {
        params.forEachIndexed { index, value ->
            val position = index + 1
            when (value) {
                BindValue.Null -> program.bindNull(position)
                is BindValue.Int -> program.bindLong(position, value.number)
                is BindValue.Real -> program.bindDouble(position, value.number)
                is BindValue.Text -> program.bindString(position, value.text)
                is BindValue.Blob -> program.bindBlob(position, value.bytes)
            }
        }
    }

    private fun stringArg(value: BindValue): String? = when (value) {
        BindValue.Null -> null
        is BindValue.Int -> value.number.toString()
        is BindValue.Real -> value.number.toString()
        is BindValue.Text -> value.text
        is BindValue.Blob -> throw SqliteCallException("sqlite_error", "unsupported bind value")
    }

    private fun cursorRows(cursor: Cursor): JSONArray {
        val rows = JSONArray()
        while (cursor.moveToNext()) {
            val row = JSONObject()
            for (index in 0 until cursor.columnCount) {
                val name = cursor.getColumnName(index)
                when (cursor.getType(index)) {
                    Cursor.FIELD_TYPE_NULL -> row.put(name, JSONObject.NULL)
                    Cursor.FIELD_TYPE_INTEGER -> row.put(name, cursor.getLong(index))
                    Cursor.FIELD_TYPE_FLOAT -> row.put(name, cursor.getDouble(index))
                    Cursor.FIELD_TYPE_STRING -> row.put(name, cursor.getString(index))
                    Cursor.FIELD_TYPE_BLOB -> {
                        val bytes = cursor.getBlob(index) ?: ByteArray(0)
                        row.put(
                            name,
                            JSONObject()
                                .put("type", "blob")
                                .put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP)),
                        )
                    }
                    else -> row.put(name, JSONObject.NULL)
                }
            }
            rows.put(row)
        }
        return rows
    }

    private fun meta(db: SQLiteDatabase, rows: JSONArray? = null): JSONObject {
        val result = db.rawQuery("SELECT last_insert_rowid(), changes()", null).use { cursor ->
            if (!cursor.moveToFirst()) throw SqliteCallException("sqlite_error", "could not read last_insert_rowid")
            JSONObject()
                .put("last_insert_row_id", cursor.getLong(0))
                .put("changes", cursor.getLong(1))
        }
        if (rows != null) result.put("rows", rows)
        return result
    }

    private fun parse(payloadJson: String): JSONObject {
        if (payloadJson.isBlank()) return JSONObject()
        return try {
            JSONObject(payloadJson)
        } catch (_: JSONException) {
            throw SqliteCallException("sqlite_error", "payload is not JSON")
        }
    }

    private fun databaseName(payload: JSONObject): String {
        val name = if (!payload.has("database") || payload.isNull("database")) {
            null
        } else {
            payload.get("database") as? String
        }
        if (name == null || !validName(name)) {
            throw SqliteCallException("invalid_database_name", "Invalid database name '${name ?: "missing"}'")
        }
        return name
    }

    private fun validName(name: String): Boolean {
        return name.isNotEmpty() && name != "." && !name.contains('/') && !name.contains('\\') && !name.contains("..") && !name.contains('\u0000')
    }

    private fun source(payload: JSONObject): String {
        val sql = if (!payload.has("source") || payload.isNull("source")) null else payload.get("source") as? String
        return sql ?: throw SqliteCallException("sqlite_error", "source must be a string")
    }

    private fun statementId(payload: JSONObject): String {
        val id = if (!payload.has("statement") || payload.isNull("statement")) null else payload.get("statement") as? String
        if (id.isNullOrEmpty()) throw SqliteCallException("sqlite_error", "statement must be a string")
        return id
    }

    private fun binds(sql: String, payload: JSONObject): List<BindValue> {
        if (!payload.has("params") || payload.isNull("params")) return emptyList()
        return when (val raw = payload.get("params")) {
            is JSONArray -> List(raw.length()) { index -> bindJson(if (raw.isNull(index)) null else raw.get(index)) }
            is JSONObject -> parameterTokens(sql).map { token ->
                if (!raw.has(token)) throw SqliteCallException("sqlite_error", "missing parameter $token")
                bindJson(if (raw.isNull(token)) null else raw.get(token))
            }
            else -> throw SqliteCallException("sqlite_error", "params must be an array or an object")
        }
    }

    private fun bindJson(value: Any?): BindValue = when (value) {
        null, JSONObject.NULL -> BindValue.Null
        is Boolean -> BindValue.Int(if (value) 1 else 0)
        is Int -> BindValue.Int(value.toLong())
        is Long -> BindValue.Int(value)
        is Double -> if (value.isFinite() && value % 1.0 == 0.0 && value <= Long.MAX_VALUE.toDouble() && value >= Long.MIN_VALUE.toDouble()) {
            BindValue.Int(value.toLong())
        } else {
            BindValue.Real(value)
        }
        is Float -> bindJson(value.toDouble())
        is String -> BindValue.Text(value)
        is JSONObject -> {
            if (value.optString("type") == "blob" && value.has("base64")) {
                BindValue.Blob(Base64.decode(value.getString("base64"), Base64.DEFAULT))
            } else {
                throw SqliteCallException("sqlite_error", "unsupported bind value")
            }
        }
        else -> throw SqliteCallException("sqlite_error", "unsupported bind value")
    }

    private fun parameterTokens(sql: String): List<String> {
        val tokens = mutableListOf<String>()
        var index = 0
        var quote: Char? = null
        while (index < sql.length) {
            val char = sql[index]
            if (quote != null) {
                if (char == quote) {
                    if (index + 1 < sql.length && sql[index + 1] == quote) {
                        index += 2
                        continue
                    }
                    quote = null
                }
                index += 1
                continue
            }
            if (char == '\'' || char == '"' || char == '`') {
                quote = char
                index += 1
                continue
            }
            if (char == '-' && index + 1 < sql.length && sql[index + 1] == '-') {
                while (index < sql.length && sql[index] != '\n') index += 1
                continue
            }
            if (char == '/' && index + 1 < sql.length && sql[index + 1] == '*') {
                index += 2
                while (index + 1 < sql.length && !(sql[index] == '*' && sql[index + 1] == '/')) index += 1
                index = minOf(sql.length, index + 2)
                continue
            }
            if (char == '?' || char == '$' || char == ':' || char == '@') {
                val start = index
                index += 1
                if (char == '?') {
                    while (index < sql.length && sql[index].isDigit()) index += 1
                } else {
                    while (index < sql.length && (sql[index].isLetterOrDigit() || sql[index] == '_')) index += 1
                }
                tokens.add(sql.substring(start, index))
                continue
            }
            index += 1
        }
        return tokens
    }

    private fun splitSql(sql: String): List<String> {
        val statements = mutableListOf<String>()
        val buffer = StringBuilder()
        var index = 0
        var quote: Char? = null
        while (index < sql.length) {
            val char = sql[index]
            if (quote != null) {
                buffer.append(char)
                if (char == quote) {
                    if (index + 1 < sql.length && sql[index + 1] == quote) {
                        buffer.append(sql[index + 1])
                        index += 2
                        continue
                    }
                    quote = null
                }
                index += 1
                continue
            }
            if (char == '\'' || char == '"') {
                quote = char
                buffer.append(char)
                index += 1
                continue
            }
            if (char == '-' && index + 1 < sql.length && sql[index + 1] == '-') {
                while (index < sql.length && sql[index] != '\n') {
                    buffer.append(sql[index])
                    index += 1
                }
                continue
            }
            if (char == ';') {
                val statement = buffer.toString().trim()
                if (statement.isNotEmpty()) statements.add(statement)
                buffer.clear()
                index += 1
                continue
            }
            buffer.append(char)
            index += 1
        }
        val tail = buffer.toString().trim()
        if (tail.isNotEmpty()) statements.add(tail)
        return statements
    }

    private fun kindOf(sql: String): Kind {
        return when (firstKeyword(sql)?.uppercase()) {
            "SELECT", "PRAGMA", "EXPLAIN", "VALUES" -> Kind.QUERY
            "INSERT", "REPLACE" -> Kind.INSERT
            "WITH" -> when {
                Regex("(?i)\\b(INSERT|REPLACE)\\b").containsMatchIn(sql) -> Kind.INSERT
                Regex("(?i)\\b(UPDATE|DELETE)\\b").containsMatchIn(sql) -> Kind.WRITE
                else -> Kind.QUERY
            }
            else -> Kind.WRITE
        }
    }

    private fun firstKeyword(sql: String): String? {
        var index = 0
        while (index < sql.length) {
            val char = sql[index]
            if (char.isWhitespace()) {
                index += 1
                continue
            }
            if (char == '-' && index + 1 < sql.length && sql[index + 1] == '-') {
                while (index < sql.length && sql[index] != '\n') index += 1
                continue
            }
            if (char == '/' && index + 1 < sql.length && sql[index + 1] == '*') {
                index += 2
                while (index + 1 < sql.length && !(sql[index] == '*' && sql[index + 1] == '/')) index += 1
                index = minOf(sql.length, index + 2)
                continue
            }
            val start = index
            while (index < sql.length && sql[index].isLetter()) index += 1
            if (index == start) return null
            return sql.substring(start, index)
        }
        return null
    }

    private fun ok(value: Any?): String {
        return JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()
    }

    private fun err(code: String, message: String): String {
        return JSONObject().put("ok", false).put("code", code).put("message", message).toString()
    }

    private enum class Kind { QUERY, INSERT, WRITE }

    private class Prepared(
        val database: String,
        val sql: String,
        val kind: Kind,
        val statement: SQLiteStatement?,
    )

    private sealed class BindValue {
        data object Null : BindValue()
        data class Int(val number: Long) : BindValue()
        data class Real(val number: Double) : BindValue()
        data class Text(val text: String) : BindValue()
        data class Blob(val bytes: ByteArray) : BindValue()
    }

    private class SqliteCallException(val code: String, message: String) : Exception(message)
}
