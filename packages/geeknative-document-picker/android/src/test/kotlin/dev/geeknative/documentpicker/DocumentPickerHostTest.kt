package dev.geeknative.documentpicker

import android.app.Application
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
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
class DocumentPickerHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(DocumentPickerPlugin.invoke(context, "open", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("open"))
    }

    @Test
    fun aBrokenPayloadCannotBeRead() = runBlocking {
        val body = JSONObject(DocumentPickerPlugin.invoke(context, "pick", "not-json"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
    }

    @Test
    fun pickWithoutADocumentAppIsUnavailable() = runBlocking {
        val body = JSONObject(DocumentPickerPlugin.invoke(context, "pick", """{"types":[],"multiple":false,"copy_to_cache":true}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
        assertEquals("No document picker is available", body.getString("message"))
    }

    @Test
    fun theOpenIntentFiltersMimeTypes() {
        val any = parseOptions("""{"types":[],"multiple":false}""")!!
        val open = DocumentIntents.open(any)
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, open.action)
        assertEquals("*/*", open.type)
        assertFalse(open.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))

        val pdfs = parseOptions("""{"types":["application/pdf","text/plain"],"multiple":true,"copy_to_cache":false}""")!!
        val filtered = DocumentIntents.open(pdfs)
        assertEquals("*/*", filtered.type)
        assertTrue(filtered.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))
        assertEquals(listOf("application/pdf", "text/plain"), filtered.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)?.toList())
        assertFalse(pdfs.copyToCache)
    }
}
