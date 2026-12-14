package dev.geeknative.clipboard

import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ClipboardHostTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

    @Before
    fun resetClipboard() {
        runBlocking {
            val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            if (Build.VERSION.SDK_INT >= 28) runCatching { manager.clearPrimaryClip() }
            ClipboardPlugin.invoke(context, "take_clipboard_events", "{}")
        }
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(ClipboardPlugin.invoke(context, "paste", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("paste"))
    }

    @Test
    fun stringRoundTrip() = runBlocking {
        val wrote = JSONObject(
            ClipboardPlugin.invoke(
                context,
                "set_string",
                """{"text":"hello","input_format":"plain_text","is_sensitive":false,"local_only":false}""",
            ),
        )
        assertTrue(wrote.getBoolean("data"))
        val read = JSONObject(ClipboardPlugin.invoke(context, "get_string", """{"preferred_format":"plain_text"}"""))
        assertEquals("hello", read.getString("data"))
        val has = JSONObject(ClipboardPlugin.invoke(context, "has_string", "{}"))
        assertTrue(has.getBoolean("data"))
    }

    @Test
    fun htmlRoundTrip() = runBlocking {
        assertTrue(
            JSONObject(
                ClipboardPlugin.invoke(context, "set_string", """{"text":"<b>hi</b>","input_format":"html"}"""),
            ).getBoolean("ok"),
        )
        val html = JSONObject(ClipboardPlugin.invoke(context, "get_string", """{"preferred_format":"html"}"""))
        assertEquals("<b>hi</b>", html.getString("data"))
        val plain = JSONObject(ClipboardPlugin.invoke(context, "get_string", "{}"))
        assertEquals("hi", plain.getString("data"))
    }

    @Test
    fun imageRoundTripReportsSize() = runBlocking {
        val wrote = JSONObject(
            ClipboardPlugin.invoke(context, "set_image", """{"base64":"$png","is_sensitive":false}"""),
        )
        assertTrue(wrote.getBoolean("ok"))
        assertTrue(wrote.isNull("data"))
        val read = JSONObject(
            ClipboardPlugin.invoke(context, "get_image", """{"format":"png","jpeg_quality":1}"""),
        )
        assertTrue(read.getBoolean("ok"))
        val data = read.getJSONObject("data")
        assertTrue(data.getString("data").startsWith("data:image/png;base64,"))
        val size = data.getJSONObject("size")
        assertEquals(1, size.getInt("width"))
        assertEquals(1, size.getInt("height"))
        assertTrue(JSONObject(ClipboardPlugin.invoke(context, "has_image", "{}")).getBoolean("data"))
    }

    @Test
    fun urlMethodsAreUnavailable() = runBlocking {
        for (method in listOf("get_url", "has_url")) {
            val body = JSONObject(ClipboardPlugin.invoke(context, method, "{}"))
            assertFalse(body.getBoolean("ok"))
            assertEquals("unavailable", body.getString("code"))
        }
        val set = JSONObject(ClipboardPlugin.invoke(context, "set_url", """{"url":"https://example.com"}"""))
        assertEquals("unavailable", set.getString("code"))
        val bad = JSONObject(ClipboardPlugin.invoke(context, "set_url", """{"url":"not a url"}"""))
        assertEquals("invalid_argument", bad.getString("code"))
    }

    @Test
    fun aSensitiveStringSetsTheAndroidFlag() = runBlocking {
        val body = JSONObject(
            ClipboardPlugin.invoke(
                context,
                "set_string",
                """{"text":"secret","input_format":"plain_text","is_sensitive":true}""",
            ),
        )
        assertTrue(body.getBoolean("data"))
        val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val extras = manager.primaryClip!!.description.extras
        assertTrue(extras!!.getBoolean(ClipDescription.EXTRA_IS_SENSITIVE))
    }

    @Test
    fun aStringWriteIsAClipboardEvent() = runBlocking {
        ClipboardPlugin.invoke(context, "set_string", """{"text":"hello","input_format":"plain_text"}""")
        val body = JSONObject(ClipboardPlugin.invoke(context, "take_clipboard_events", "{}"))
        val events = body.getJSONArray("data")
        assertEquals(1, events.length())
        val types = events.getJSONObject(0).getJSONArray("content_types")
        assertEquals("plain_text", types.getString(0))
    }

    @Test
    fun anEmptyImageIsRejected() = runBlocking {
        val body = JSONObject(ClipboardPlugin.invoke(context, "set_image", """{"base64":""}"""))
        assertEquals("invalid_argument", body.getString("code"))
        assertEquals("image base64 must not be empty", body.getString("message"))
    }
}
