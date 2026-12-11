package dev.geeknative.screencapture

import android.Manifest
import android.app.Activity
import android.app.Application
import android.view.WindowManager
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ScreenCaptureHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @After
    fun resetHost() {
        runBlocking {
            for (key in listOf("default", "checkout", "receipt")) {
                ScreenCapturePlugin.invoke(context, "allow_screen_capture", """{"key":"$key"}""")
            }
            ScreenCapturePlugin.invoke(context, "disable_screenshot_detection", "{}")
            ScreenCapturePlugin.invoke(context, "disable_app_switcher_protection", "{}")
        }
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(ScreenCapturePlugin.invoke(context, "record_screen", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("record_screen"))
    }

    @Test
    fun captureCanBeBlockedOnAndroid() = runBlocking {
        val available = JSONObject(ScreenCapturePlugin.invoke(context, "is_available", "{}"))
        assertTrue(available.getBoolean("data"))
        val captured = JSONObject(ScreenCapturePlugin.invoke(context, "is_screen_captured", "{}"))
        assertFalse(captured.getBoolean("data"))
    }

    @Test
    fun preventWithoutAnActivityIsUnavailable() = runBlocking {
        val body = JSONObject(ScreenCapturePlugin.invoke(context, "prevent_screen_capture", """{"key":"checkout"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("screen_capture_unavailable", body.getString("code"))
        assertEquals("The host Context is not an Activity", body.getString("message"))
        val prevented = JSONObject(ScreenCapturePlugin.invoke(context, "is_screen_capture_prevented", "{}"))
        assertFalse(prevented.getBoolean("data"))
    }

    @Test
    fun anEmptyKeyIsRejected() = runBlocking {
        val missing = JSONObject(ScreenCapturePlugin.invoke(context, "prevent_screen_capture", "{}"))
        assertEquals("invalid_payload", missing.getString("code"))
        assertEquals("screen capture key must not be empty", missing.getString("message"))
        val blank = JSONObject(ScreenCapturePlugin.invoke(context, "allow_screen_capture", """{"key":""}"""))
        assertEquals("invalid_payload", blank.getString("code"))
    }

    @Test
    fun oneKeyStaysBlockedUntilEveryKeyIsAllowed() = runBlocking {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        assertTrue(JSONObject(ScreenCapturePlugin.invoke(activity, "prevent_screen_capture", """{"key":"checkout"}""")).getBoolean("ok"))
        assertTrue(secure(activity))
        ScreenCapturePlugin.invoke(activity, "prevent_screen_capture", """{"key":"receipt"}""")
        ScreenCapturePlugin.invoke(activity, "allow_screen_capture", """{"key":"checkout"}""")
        assertTrue(JSONObject(ScreenCapturePlugin.invoke(activity, "is_screen_capture_prevented", "{}")).getBoolean("data"))
        assertTrue(secure(activity))
        ScreenCapturePlugin.invoke(activity, "allow_screen_capture", """{"key":"receipt"}""")
        assertFalse(JSONObject(ScreenCapturePlugin.invoke(activity, "is_screen_capture_prevented", "{}")).getBoolean("data"))
        assertFalse(secure(activity))
    }

    @Test
    fun allowingAKeyThatWasNeverPreventedDoesNothing() = runBlocking {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val body = JSONObject(ScreenCapturePlugin.invoke(activity, "allow_screen_capture", """{"key":"checkout"}"""))
        assertTrue(body.getBoolean("ok"))
        assertFalse(secure(activity))
    }

    @Test
    fun permissionFollowsDetectScreenCapture() = runBlocking {
        val denied = JSONObject(ScreenCapturePlugin.invoke(context, "get_permission", "{}"))
        assertEquals("denied", denied.getString("data"))
        shadowOf(context).grantPermissions(Manifest.permission.DETECT_SCREEN_CAPTURE)
        val granted = JSONObject(ScreenCapturePlugin.invoke(context, "request_permission", "{}"))
        assertEquals("granted", granted.getString("data"))
    }

    @Test
    fun detectionWithoutPermissionIsDenied() = runBlocking {
        val body = JSONObject(ScreenCapturePlugin.invoke(context, "enable_screenshot_detection", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("permission_denied", body.getString("code"))
        assertEquals("DETECT_SCREEN_CAPTURE was not granted", body.getString("message"))
    }

    @Test
    fun detectionOnAndroid14NeedsAnActivity() = runBlocking {
        shadowOf(context).grantPermissions(Manifest.permission.DETECT_SCREEN_CAPTURE)
        val body = JSONObject(ScreenCapturePlugin.invoke(context, "enable_screenshot_detection", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("screen_capture_unavailable", body.getString("code"))
        assertEquals("The host Context is not an Activity", body.getString("message"))
    }

    @Test
    @Config(sdk = [33])
    fun detectionOnAndroid13NeedsPhotoPermission() = runBlocking {
        val denied = JSONObject(ScreenCapturePlugin.invoke(context, "enable_screenshot_detection", "{}"))
        assertFalse(denied.getBoolean("ok"))
        assertEquals("permission_denied", denied.getString("code"))
        assertTrue(denied.getString("message").contains("READ_MEDIA_IMAGES"))

        shadowOf(context).grantPermissions(Manifest.permission.READ_MEDIA_IMAGES)
        val enabled = JSONObject(ScreenCapturePlugin.invoke(context, "enable_screenshot_detection", "{}"))
        assertTrue(enabled.getBoolean("ok"))
        val events = JSONObject(ScreenCapturePlugin.invoke(context, "take_screenshot_events", "{}"))
        assertEquals(0, events.getJSONObject("data").getInt("count"))
        assertTrue(JSONObject(ScreenCapturePlugin.invoke(context, "disable_screenshot_detection", "{}")).getBoolean("ok"))
    }

    @Test
    fun appSwitcherProtectionSetsTheSecureFlagWithoutACaptureKey() = runBlocking {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val invalid = JSONObject(
            ScreenCapturePlugin.invoke(activity, "enable_app_switcher_protection", """{"blur_intensity":1.5}"""),
        )
        assertEquals("invalid_argument", invalid.getString("code"))
        assertEquals("blur intensity must be a number between 0 and 1", invalid.getString("message"))
        assertFalse(secure(activity))

        assertTrue(
            JSONObject(ScreenCapturePlugin.invoke(activity, "enable_app_switcher_protection", """{"blur_intensity":0.25}"""))
                .getBoolean("ok"),
        )
        assertTrue(secure(activity))
        ScreenCapturePlugin.invoke(activity, "disable_app_switcher_protection", "{}")
        assertFalse(secure(activity))
    }

    private fun secure(activity: Activity): Boolean {
        return (activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
    }
}
