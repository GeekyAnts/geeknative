package dev.geeknative.filesystem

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
class FileSystemHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = call("reboot", "{}")
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("reboot"))
    }

    @Test
    fun filesAndDirectoriesRoundTripInsideDocumentAndCache() = runBlocking {
        val paths = call("get_paths", "{}").getJSONObject("data")
        assertTrue(paths.isNull("bundle"))
        assertTrue(paths.getString("document").startsWith("file://"))
        assertTrue(paths.getString("cache").startsWith("file://"))
        val space = call("get_disk_space", "{}")
        assertTrue(space.getBoolean("ok"))
        assertFalse(space.getJSONObject("data").isNull("available"))
        assertFalse(space.getJSONObject("data").isNull("total"))

        val document = paths.getString("document")
        val directory = "$document/suite/notes/drafts"
        assertTrue(call("directory_create", json("uri" to directory, "overwrite" to false, "intermediates" to true)).getBoolean("ok"))
        val file = "$directory/hello.txt"
        assertTrue(call("file_create", json("uri" to file, "overwrite" to false, "intermediates" to false)).getBoolean("ok"))
        assertEquals("already_exists", call("file_create", json("uri" to file, "overwrite" to false, "intermediates" to false)).getString("code"))
        assertTrue(call("file_write", json("uri" to file, "text" to "Hello")).getBoolean("ok"))
        assertEquals("Hello", call("file_read_text", json("uri" to file)).getString("data"))

        val binary = "$directory/bin.dat"
        assertTrue(call("file_create", json("uri" to binary, "overwrite" to false, "intermediates" to false)).getBoolean("ok"))
        assertTrue(call("file_write", json("uri" to binary, "base64" to "AP8K")).getBoolean("ok"))
        assertEquals("AP8K", call("file_read_bytes", json("uri" to binary)).getString("data"))

        val nested = "$document/suite/made/deep.txt"
        assertTrue(call("file_create", json("uri" to nested, "overwrite" to false, "intermediates" to true)).getBoolean("ok"))

        val listed = call("directory_list", json("uri" to directory)).getJSONArray("data")
        assertEquals(listOf("bin.dat", "hello.txt"), names(listed))

        val details = call("file_info", json("uri" to file, "md5" to true)).getJSONObject("data")
        assertTrue(details.getBoolean("exists"))
        assertEquals(5, details.getInt("size"))
        assertEquals("8b1a9953c4611296a827abf8c47804d7", details.getString("md5"))
        assertTrue(details.getDouble("modification_time") >= 0)
        assertTrue(call("file_info", json("uri" to file, "md5" to false)).getJSONObject("data").isNull("md5"))
        assertEquals("not_a_file", call("file_info", json("uri" to directory)).getString("code"))
        assertEquals("not_a_directory", call("directory_info", json("uri" to file)).getString("code"))
        assertFalse(call("file_info", json("uri" to "$directory/missing.txt")).getJSONObject("data").getBoolean("exists"))

        val copied = "$directory/hello-copy.txt"
        assertTrue(call("file_copy", json("from" to file, "to" to copied)).getBoolean("ok"))
        assertEquals("Hello", call("file_read_text", json("uri" to copied)).getString("data"))
        assertEquals("already_exists", call("file_copy", json("from" to file, "to" to copied)).getString("code"))
        assertTrue(call("file_rename", json("uri" to copied, "name" to "renamed.txt")).getBoolean("ok"))
        assertEquals("Hello", call("file_read_text", json("uri" to "$directory/renamed.txt")).getString("data"))
        assertEquals("not_found", call("file_read_text", json("uri" to copied)).getString("code"))

        val moved = paths.getString("cache") + "/moved.txt"
        assertTrue(call("file_move", json("from" to file, "to" to moved)).getBoolean("ok"))
        assertEquals("Hello", call("file_read_text", json("uri" to moved)).getString("data"))
        assertEquals("not_found", call("file_read_text", json("uri" to file)).getString("code"))

        val folder = "$document/suite/folder"
        assertTrue(call("directory_create", json("uri" to folder, "overwrite" to false, "intermediates" to true)).getBoolean("ok"))
        val inside = "$folder/inside.txt"
        assertTrue(call("file_create", json("uri" to inside, "overwrite" to false, "intermediates" to false)).getBoolean("ok"))
        assertTrue(call("file_write", json("uri" to inside, "text" to "inside")).getBoolean("ok"))
        val folderCopy = "$document/suite/folder-copy"
        assertTrue(call("directory_copy", json("from" to folder, "to" to folderCopy)).getBoolean("ok"))
        assertEquals("inside", call("file_read_text", json("uri" to "$folderCopy/inside.txt")).getString("data"))
        assertTrue(call("directory_delete", json("uri" to folder)).getBoolean("ok"))
        assertEquals("not_found", call("directory_list", json("uri" to folder)).getString("code"))
        assertEquals("inside", call("file_read_text", json("uri" to "$folderCopy/inside.txt")).getString("data"))

        assertEquals("not_found", call("file_delete", json("uri" to "$directory/missing.txt")).getString("code"))
        assertEquals("not_a_file", call("file_delete", json("uri" to directory)).getString("code"))
        assertEquals(
            "path_escapes_root",
            call("file_create", json("uri" to "$document/../../outside.txt", "overwrite" to false, "intermediates" to true)).getString("code"),
        )
    }

    private suspend fun call(method: String, payload: String): JSONObject =
        JSONObject(FileSystemPlugin.invoke(context, method, payload))

    private fun json(vararg pairs: Pair<String, Any>): String {
        val body = JSONObject()
        pairs.forEach { (key, value) -> body.put(key, value) }
        return body.toString()
    }

    private fun names(entries: JSONArray): List<String> =
        (0 until entries.length()).map { entries.getJSONObject(it).getString("name") }
}
