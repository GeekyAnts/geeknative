package dev.geeknative.sharing

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SharingHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @After
    fun reset() {
        SharingSession.resetForTest()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(SharingPlugin.invoke(context, "draft", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("draft"))
    }

    @Test
    fun availabilityIsTrue() = runBlocking {
        val body = JSONObject(SharingPlugin.invoke(context, "is_available", "{}"))
        assertTrue(body.getBoolean("ok"))
        assertTrue(body.getBoolean("data"))
    }

    @Test
    fun shareRejectsARemoteUrl() = runBlocking {
        val body = JSONObject(SharingPlugin.invoke(context, "share", """{"url":"https://example.com/a.png"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
        assertTrue(body.getString("message").contains("https"))
    }

    @Test
    fun shareRejectsAnUnreadableFile() = runBlocking {
        val body = JSONObject(SharingPlugin.invoke(context, "share", """{"url":"file:///no/such/geeknative-sharing-file.txt"}"""))
        assertEquals("permission_denied", body.getString("code"))
    }

    @Test
    fun aSecondShareWhileOneIsOpenIsInProgress() = runBlocking {
        val file = File(context.cacheDir, "note.txt")
        file.writeText("hi")
        SharingSession.markBusyForTest()
        val payload = JSONObject().put("url", Uri.fromFile(file).toString()).toString()
        val body = JSONObject(SharingPlugin.invoke(context, "share", payload))
        assertEquals("sharing_in_progress", body.getString("code"))
    }

    @Test
    fun chooserUsesTheMimeTypeAndDialogTitle() {
        val intent = SharingIntents.chooser(Uri.parse("content://app/note.txt"), "image/jpeg", "Share image")
        assertEquals(Intent.ACTION_CHOOSER, intent.action)
        assertEquals("Share image", intent.getStringExtra(Intent.EXTRA_TITLE))
        val send = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        assertEquals(Intent.ACTION_SEND, send!!.action)
        assertEquals("image/jpeg", send.type)
        assertEquals("content://app/note.txt", send.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java).toString())
    }

    @Test
    fun mimeFallsBackToTheFileName() {
        assertEquals("image/jpeg", SharingIntents.mimeType(File("photo.jpg"), null))
        assertEquals("text/plain", SharingIntents.mimeType(File("note.txt"), ""))
        assertEquals("*/*", SharingIntents.mimeType(File("blob"), null))
    }
}
