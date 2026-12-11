package dev.geeknative.sqlite

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SqlitePluginTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private val schema = """
        CREATE TABLE test (id INTEGER PRIMARY KEY NOT NULL, value TEXT NOT NULL, intValue INTEGER);
        CREATE TABLE extra (id INTEGER);
    """.trimIndent()

    @Test
    fun unknownMethodIsAnErrorEnvelope() {
        val body = call("not_a_method", JSONObject())
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("not_a_method"))
    }

    @Test
    fun runBeforeOpenIsDatabaseNotOpen() {
        val database = "not-open.db"
        reset(database)
        val body = call(
            "run",
            JSONObject().put("database", database).put("source", "SELECT 1").put("params", JSONArray()),
        )
        assertFalse(body.getBoolean("ok"))
        assertEquals("database_not_open", body.getString("code"))
    }

    @Test
    fun nameContainingDotDotIsInvalid() {
        val body = call("open", JSONObject().put("database", "../secret.db"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_database_name", body.getString("code"))
    }

    @Test
    fun execRunAndGetReturnBoundRows() {
        val database = "crud.db"
        reset(database)
        assertTrue(call("open", JSONObject().put("database", database)).getBoolean("ok"))
        assertTrue(call("open", JSONObject().put("database", database)).getBoolean("ok"))
        assertTrue(call("exec", JSONObject().put("database", database).put("source", schema)).getBoolean("ok"))

        val inserted = call(
            "run",
            JSONObject()
                .put("database", database)
                .put("source", "INSERT INTO test (value, intValue) VALUES (?, ?)")
                .put("params", JSONArray().put("aaa").put(100)),
        )
        assertTrue(inserted.getBoolean("ok"))
        assertEquals(1, inserted.getJSONObject("data").getInt("last_insert_row_id"))
        assertEquals(1, inserted.getJSONObject("data").getInt("changes"))

        val first = call(
            "get_first",
            JSONObject()
                .put("database", database)
                .put("source", "SELECT value, intValue FROM test WHERE value = ?")
                .put("params", JSONArray().put("aaa")),
        )
        assertEquals("aaa", first.getJSONObject("data").getString("value"))
        assertEquals(100, first.getJSONObject("data").getInt("intValue"))

        val named = call(
            "run",
            JSONObject()
                .put("database", database)
                .put("source", "INSERT INTO test (value, intValue) VALUES (\$value, \$intValue)")
                .put("params", JSONObject().put("\$value", "bbb").put("\$intValue", 200)),
        )
        assertEquals(1, named.getJSONObject("data").getInt("changes"))

        val rows = call(
            "get_all",
            JSONObject()
                .put("database", database)
                .put("source", "SELECT value, intValue FROM test ORDER BY id")
                .put("params", JSONArray()),
        ).getJSONArray("data")
        assertEquals(2, rows.length())
        assertEquals("aaa", rows.getJSONObject(0).getString("value"))
        assertEquals(100, rows.getJSONObject(0).getInt("intValue"))
        assertEquals("bbb", rows.getJSONObject(1).getString("value"))
        assertEquals(200, rows.getJSONObject(1).getInt("intValue"))
        reset(database)
    }

    @Test
    fun rollbackDropsTheInsertAndCommitKeepsIt() {
        val database = "tx.db"
        reset(database)
        call("open", JSONObject().put("database", database))
        call("exec", JSONObject().put("database", database).put("source", schema))

        call("begin", JSONObject().put("database", database))
        call(
            "run",
            JSONObject()
                .put("database", database)
                .put("source", "INSERT INTO test (value, intValue) VALUES (?, ?)")
                .put("params", JSONArray().put("temp").put(1)),
        )
        call("rollback", JSONObject().put("database", database))
        val rolled = call(
            "get_all",
            JSONObject().put("database", database).put("source", "SELECT value FROM test").put("params", JSONArray()),
        )
        assertEquals(0, rolled.getJSONArray("data").length())

        call("begin", JSONObject().put("database", database))
        call(
            "run",
            JSONObject()
                .put("database", database)
                .put("source", "INSERT INTO test (value, intValue) VALUES (?, ?)")
                .put("params", JSONArray().put("kept").put(2)),
        )
        call("commit", JSONObject().put("database", database))
        val kept = call(
            "get_all",
            JSONObject().put("database", database).put("source", "SELECT value FROM test").put("params", JSONArray()),
        ).getJSONArray("data")
        assertEquals(1, kept.length())
        assertEquals("kept", kept.getJSONObject(0).getString("value"))
        reset(database)
    }

    @Test
    fun prepareExecuteAndFinalizeReuseAStatement() {
        val database = "stmt.db"
        reset(database)
        call("open", JSONObject().put("database", database))
        call("exec", JSONObject().put("database", database).put("source", schema))
        val prepared = call(
            "prepare",
            JSONObject()
                .put("database", database)
                .put("source", "INSERT INTO test (value, intValue) VALUES (?, ?)"),
        )
        val id = prepared.getJSONObject("data").getString("statement")
        val first = call("execute", JSONObject().put("statement", id).put("params", JSONArray().put("p1").put(1)))
        val second = call("execute", JSONObject().put("statement", id).put("params", JSONArray().put("p2").put(2)))
        assertEquals(1, first.getJSONObject("data").getInt("changes"))
        assertEquals(
            first.getJSONObject("data").getInt("last_insert_row_id") + 1,
            second.getJSONObject("data").getInt("last_insert_row_id"),
        )
        assertTrue(call("finalize", JSONObject().put("statement", id)).getBoolean("ok"))
        val rows = call(
            "get_all",
            JSONObject()
                .put("database", database)
                .put("source", "SELECT value FROM test ORDER BY id")
                .put("params", JSONArray()),
        ).getJSONArray("data")
        assertEquals("p1", rows.getJSONObject(0).getString("value"))
        assertEquals("p2", rows.getJSONObject(1).getString("value"))
        reset(database)
    }

    @Test
    fun closeKeepsTheFileAndDeleteDatabaseRemovesIt() {
        val database = "persist.db"
        reset(database)
        call("open", JSONObject().put("database", database))
        call("exec", JSONObject().put("database", database).put("source", schema))
        call(
            "run",
            JSONObject()
                .put("database", database)
                .put("source", "INSERT INTO test (value, intValue) VALUES (?, ?)")
                .put("params", JSONArray().put("aaa").put(100)),
        )
        assertTrue(call("close", JSONObject().put("database", database)).getBoolean("ok"))
        assertTrue(call("open", JSONObject().put("database", database)).getBoolean("ok"))
        val row = call(
            "get_first",
            JSONObject().put("database", database).put("source", "SELECT value FROM test").put("params", JSONArray()),
        )
        assertEquals("aaa", row.getJSONObject("data").getString("value"))

        assertTrue(call("delete_database", JSONObject().put("database", database)).getBoolean("ok"))
        assertTrue(call("open", JSONObject().put("database", database)).getBoolean("ok"))
        val gone = call(
            "get_first",
            JSONObject()
                .put("database", database)
                .put("source", "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'test'")
                .put("params", JSONArray()),
        )
        assertTrue(gone.isNull("data"))
        reset(database)
    }

    private fun call(method: String, payload: JSONObject): JSONObject {
        val raw = runBlocking { SqlitePlugin.invoke(context, method, payload.toString()) }
        return JSONObject(raw)
    }

    private fun reset(database: String) {
        val body = call("delete_database", JSONObject().put("database", database))
        assertTrue(body.getBoolean("ok"))
    }
}
