package dev.geeknative.sms

import android.app.Application
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SmsHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() {
        val body = JSONObject(SmsPlugin.invoke(context, "draft", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
    }

    @Test
    fun availabilityFollowsTheTelephonyFeature() {
        shadowOf(context.packageManager).setSystemFeature(PackageManager.FEATURE_TELEPHONY, false)
        assertFalse(JSONObject(SmsPlugin.invoke(context, "is_available", "{}")).getBoolean("data"))
        shadowOf(context.packageManager).setSystemFeature(PackageManager.FEATURE_TELEPHONY, true)
        assertTrue(JSONObject(SmsPlugin.invoke(context, "is_available", "{}")).getBoolean("data"))
    }

    @Test
    fun composeWithoutAnAttachmentUsesSmsto() {
        val request = SmsRequest(listOf("555", "666"), "Hello", emptyList())
        val intent = SmsIntents.compose(request)
        assertEquals(Intent.ACTION_SENDTO, intent.action)
        assertEquals("smsto:555;666", intent.data.toString())
        assertEquals("555;666", intent.getStringExtra("address"))
        assertEquals("Hello", intent.getStringExtra("sms_body"))
        assertTrue(intent.getBooleanExtra("exit_on_sent", false))
    }

    @Test
    fun composeKeepsTheFirstAttachment() {
        val request = SmsRequest(
            listOf("555"),
            "Hello",
            listOf(
                SmsAttachment("content://shot", "image/png", "shot.png"),
                SmsAttachment("content://other", "image/jpeg", "other.jpg"),
            ),
        )
        val intent = SmsIntents.compose(request)
        assertEquals(Intent.ACTION_SEND, intent.action)
        assertEquals("image/png", intent.type)
        assertEquals("content://shot", intent.getParcelableExtra(Intent.EXTRA_STREAM, android.net.Uri::class.java).toString())
    }

    @Test
    fun sendWithoutADefaultSmsAppIsUnavailable() {
        assertNull(Telephony.Sms.getDefaultSmsPackage(context))
        val body = JSONObject(SmsPlugin.invoke(context, "send_sms", """{"addresses":["555"],"message":"Hi"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
    }

    @Test
    fun sendRejectsAnEmptyAddress() {
        val body = JSONObject(SmsPlugin.invoke(context, "send_sms", """{"addresses":[""],"message":"Hi"}"""))
        assertEquals("invalid_payload", body.getString("code"))
    }

    @Test
    fun parseDropsARequestWhoseAttachmentIsIncomplete() {
        assertNull(SmsIntents.parse("""{"addresses":["555"],"message":"Hi","attachments":[{"uri":"content://a","mime_type":"image/png"}]}"""))
    }
}
