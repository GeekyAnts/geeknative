package dev.geeknative.blob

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
class BlobHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(BlobPlugin.invoke(context, "watch", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("watch"))
    }

    @Test
    fun omittedPartsMakeAnEmptyBlob() = runBlocking {
        withBlob("{}") { blob ->
            assertEquals(0, blob.getInt("size"))
            assertEquals("", blob.getString("mime_type"))
        }
    }

    @Test
    fun nullPartsAndANonArrayAreTypeErrors() = runBlocking {
        val missing = JSONObject(BlobPlugin.invoke(context, "create", JSONObject().put("parts", JSONObject.NULL).toString()))
        assertFalse(missing.getBoolean("ok"))
        assertEquals("type_error", missing.getString("code"))
        val objectPart = JSONObject(BlobPlugin.invoke(context, "create", JSONObject().put("parts", JSONObject().put("text", "Hi")).toString()))
        assertFalse(objectPart.getBoolean("ok"))
        assertEquals("type_error", objectPart.getString("code"))
    }

    @Test
    fun aTextPartIsUtf8AndTheTypeIsLowercased() = runBlocking {
        val payload = JSONObject()
            .put("parts", JSONArray().put(JSONObject().put("text", "Hi")))
            .put("type", "Text/Plain")
            .put("endings", "transparent")
            .toString()
        withBlob(payload) { blob ->
            assertEquals(2, blob.getInt("size"))
            assertEquals("text/plain", blob.getString("mime_type"))
            assertEquals("Hi", text(blob.getString("id")))
            assertEquals("SGk=", bytes(blob.getString("id")))
        }
    }

    @Test
    fun aTypeWithAControlCharacterOrANonAsciiCharacterIsEmpty() = runBlocking {
        val control = JSONObject()
            .put("parts", JSONArray().put(JSONObject().put("text", "Hi")))
            .put("type", "text/plain\n")
            .toString()
        withBlob(control) { blob -> assertEquals("", blob.getString("mime_type")) }
        val cafe = JSONObject().put("parts", JSONArray()).put("type", "café").toString()
        withBlob(cafe) { blob -> assertEquals("", blob.getString("mime_type")) }
    }

    @Test
    fun nativeEndingsTurnCrAndCrlfIntoLf() = runBlocking {
        val payload = JSONObject()
            .put("parts", JSONArray().put(JSONObject().put("text", "a\r\nb\rc")))
            .put("endings", "native")
            .toString()
        withBlob(payload) { blob ->
            assertEquals("a\nb\nc", text(blob.getString("id")))
            assertEquals(5, blob.getInt("size"))
        }
    }

    @Test
    fun transparentEndingsKeepCr() = runBlocking {
        val payload = JSONObject()
            .put("parts", JSONArray().put(JSONObject().put("text", "a\r\nb")))
            .put("endings", "transparent")
            .toString()
        withBlob(payload) { blob -> assertEquals("a\r\nb", text(blob.getString("id"))) }
    }

    @Test
    fun aBadEndingsValueIsATypeError() = runBlocking {
        val body = JSONObject(BlobPlugin.invoke(context, "create", """{"parts":[],"endings":"crlf"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("type_error", body.getString("code"))
        assertTrue(body.getString("message").contains("crlf"))
        assertTrue(body.getString("message").contains("native"))
    }

    @Test
    fun textBytesAndANestedBlobConcatenate() = runBlocking {
        val nestedPayload = JSONObject().put("parts", JSONArray().put(JSONObject().put("text", "C"))).toString()
        withBlob(nestedPayload) { nested ->
            val payload = JSONObject()
                .put(
                    "parts",
                    JSONArray()
                        .put(JSONObject().put("text", "A"))
                        .put(JSONObject().put("base64", "Qg=="))
                        .put(JSONObject().put("blob", nested.getString("id"))),
                )
                .put("endings", "transparent")
                .toString()
            withBlob(payload) { blob ->
                assertEquals(3, blob.getInt("size"))
                assertEquals("ABC", text(blob.getString("id")))
            }
        }
    }

    @Test
    fun sliceUsesRelativeIndexesAndANormalizedType() = runBlocking {
        val payload = JSONObject()
            .put("parts", JSONArray().put(JSONObject().put("text", "Hello")))
            .put("type", "text/plain")
            .toString()
        withBlob(payload) { blob ->
            val id = blob.getString("id")
            val middle = sliced(id, JSONObject().put("start", 0).put("end", 4).put("type", "Text/HTML"))
            assertEquals("text/html", middle.getString("mime_type"))
            assertEquals("Hell", text(middle.getString("id")))
            val tail = sliced(id, JSONObject().put("start", -2))
            assertEquals("", tail.getString("mime_type"))
            assertEquals("lo", text(tail.getString("id")))
            val empty = sliced(id, JSONObject().put("start", 4).put("end", 1))
            assertEquals(0, empty.getInt("size"))
            assertEquals("", text(empty.getString("id")))
            assertEquals("Hello", text(id))
            release(middle.getString("id"))
            release(tail.getString("id"))
            release(empty.getString("id"))
        }
    }

    @Test
    fun invalidUtf8BecomesTheReplacementCharacter() = runBlocking {
        val payload = JSONObject().put("parts", JSONArray().put(JSONObject().put("base64", "/w=="))).toString()
        withBlob(payload) { blob -> assertEquals("\uFFFD", text(blob.getString("id"))) }
    }

    @Test
    fun badBase64AndAMissingNestedBlobFailBeforeStoring() = runBlocking {
        val bad = JSONObject(
            BlobPlugin.invoke(context, "create", JSONObject().put("parts", JSONArray().put(JSONObject().put("base64", "!!!!"))).toString()),
        )
        assertFalse(bad.getBoolean("ok"))
        assertEquals("invalid_argument", bad.getString("code"))
        val missing = JSONObject(
            BlobPlugin.invoke(context, "create", JSONObject().put("parts", JSONArray().put(JSONObject().put("blob", "missing"))).toString()),
        )
        assertFalse(missing.getBoolean("ok"))
        assertEquals("not_found", missing.getString("code"))
    }

    @Test
    fun releaseThenTextOrSliceIsNotFound() = runBlocking {
        val created = JSONObject(BlobPlugin.invoke(context, "create", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", "Hi"))).toString()))
        val id = created.getJSONObject("data").getString("id")
        release(id)
        val again = JSONObject(BlobPlugin.invoke(context, "text", JSONObject().put("id", id).toString()))
        assertFalse(again.getBoolean("ok"))
        assertEquals("not_found", again.getString("code"))
        val sliced = JSONObject(BlobPlugin.invoke(context, "slice", JSONObject().put("id", id).put("start", 0).toString()))
        assertEquals("not_found", sliced.getString("code"))
    }

    private suspend fun withBlob(payload: String, check: suspend (JSONObject) -> Unit) {
        val created = JSONObject(BlobPlugin.invoke(context, "create", payload))
        assertTrue(created.getBoolean("ok"))
        val blob = created.getJSONObject("data")
        try {
            check(blob)
        } finally {
            BlobPlugin.invoke(context, "release", JSONObject().put("id", blob.getString("id")).toString())
        }
    }

    private suspend fun text(id: String): String {
        val body = JSONObject(BlobPlugin.invoke(context, "text", JSONObject().put("id", id).toString()))
        assertTrue(body.getBoolean("ok"))
        return body.getString("data")
    }

    private suspend fun bytes(id: String): String {
        val body = JSONObject(BlobPlugin.invoke(context, "bytes", JSONObject().put("id", id).toString()))
        assertTrue(body.getBoolean("ok"))
        return body.getString("data")
    }

    private suspend fun sliced(id: String, range: JSONObject): JSONObject {
        range.put("id", id)
        val body = JSONObject(BlobPlugin.invoke(context, "slice", range.toString()))
        assertTrue(body.getBoolean("ok"))
        return body.getJSONObject("data")
    }

    private suspend fun release(id: String) {
        val body = JSONObject(BlobPlugin.invoke(context, "release", JSONObject().put("id", id).toString()))
        assertTrue(body.getBoolean("ok"))
    }
}
