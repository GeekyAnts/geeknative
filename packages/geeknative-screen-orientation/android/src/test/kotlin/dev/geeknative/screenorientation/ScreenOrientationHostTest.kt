package dev.geeknative.screenorientation

import android.app.Activity
import android.app.Application
import android.content.pm.ActivityInfo
import android.view.Surface
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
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
class ScreenOrientationHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(ScreenOrientationPlugin.invoke(context, "spin", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("spin"))
    }

    @Test
    fun aContextThatIsNotAnActivityCannotReadOrLock() = runBlocking {
        HostActivity.clearForTest()
        for (method in listOf("get_orientation", "get_orientation_lock", "lock", "unlock")) {
            val payload = if (method == "lock") """{"lock":"portrait_up"}""" else "{}"
            val body = JSONObject(ScreenOrientationPlugin.invoke(context, method, payload))
            assertFalse(method, body.getBoolean("ok"))
            assertEquals(method, "orientation_unavailable", body.getString("code"))
        }
    }

    @Test
    @Suppress("DEPRECATION")
    fun theApplicationContextLocksTheResumedActivity() = runBlocking {
        HostActivity.install(context)
        val activity = activity()
        val display = activity.windowManager.defaultDisplay
        shadowOf(display).setWidth(400)
        shadowOf(display).setHeight(800)
        shadowOf(display).setRotation(Surface.ROTATION_0)
        val locked = JSONObject(ScreenOrientationPlugin.invoke(context, "lock", """{"lock":"landscape_right"}"""))
        assertTrue(locked.getBoolean("ok"))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE, activity.requestedOrientation)
        val current = JSONObject(ScreenOrientationPlugin.invoke(context, "get_orientation", "{}"))
        assertEquals("portrait_up", current.getString("data"))
    }

    @Test
    fun lockLandscapeRightThenUnlockRestoresDefault() = runBlocking {
        val activity = activity()
        val locked = JSONObject(ScreenOrientationPlugin.invoke(activity, "lock", """{"lock":"landscape_right"}"""))
        assertTrue(locked.getBoolean("ok"))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE, activity.requestedOrientation)
        val current = JSONObject(ScreenOrientationPlugin.invoke(activity, "get_orientation_lock", "{}"))
        assertEquals("landscape_right", current.getString("data"))

        val unlocked = JSONObject(ScreenOrientationPlugin.invoke(activity, "unlock", "{}"))
        assertTrue(unlocked.getBoolean("ok"))
        assertEquals(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED, activity.requestedOrientation)
        val restored = JSONObject(ScreenOrientationPlugin.invoke(activity, "get_orientation_lock", "{}"))
        assertEquals("default", restored.getString("data"))
    }

    @Test
    fun otherAndUnknownCannotBeApplied() = runBlocking {
        val activity = activity()
        for (payload in listOf("""{"lock":"other"}""", """{"lock":"unknown"}""", "{}", """{"lock":"sideways"}""")) {
            val body = JSONObject(ScreenOrientationPlugin.invoke(activity, "lock", payload))
            assertEquals(payload, "invalid_argument", body.getString("code"))
        }
    }

    @Test
    fun knownPoliciesAreSupported() = runBlocking {
        val portrait = JSONObject(ScreenOrientationPlugin.invoke(context, "supports_orientation_lock", """{"lock":"portrait"}"""))
        assertTrue(portrait.getBoolean("data"))
        val other = JSONObject(ScreenOrientationPlugin.invoke(context, "supports_orientation_lock", """{"lock":"other"}"""))
        assertFalse(other.getBoolean("data"))
        val missing = JSONObject(ScreenOrientationPlugin.invoke(context, "supports_orientation_lock", "{}"))
        assertEquals("invalid_argument", missing.getString("code"))
    }

    @Test
    fun portraitNaturalRotationMatchesExpo() {
        assertEquals("portrait_up", ScreenOrientationPlugin.screenOrientation(Surface.ROTATION_0, 400, 800))
        assertEquals("landscape_right", ScreenOrientationPlugin.screenOrientation(Surface.ROTATION_90, 800, 400))
        assertEquals("portrait_down", ScreenOrientationPlugin.screenOrientation(Surface.ROTATION_180, 400, 800))
        assertEquals("landscape_left", ScreenOrientationPlugin.screenOrientation(Surface.ROTATION_270, 800, 400))
        assertEquals("landscape_right", ScreenOrientationPlugin.screenOrientation(Surface.ROTATION_0, 800, 400))
    }

    @Test
    @Suppress("DEPRECATION")
    fun theActivityDisplayReportsThatOrientation() = runBlocking {
        val activity = activity()
        val display = activity.windowManager.defaultDisplay
        shadowOf(display).setWidth(400)
        shadowOf(display).setHeight(800)
        shadowOf(display).setRotation(Surface.ROTATION_0)
        val body = JSONObject(ScreenOrientationPlugin.invoke(activity, "get_orientation", "{}"))
        assertEquals("portrait_up", body.getString("data"))
    }

    private fun activity(): Activity = Robolectric.buildActivity(Activity::class.java).setup().get()
}
