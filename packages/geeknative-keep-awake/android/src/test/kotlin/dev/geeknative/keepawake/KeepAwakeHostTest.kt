package dev.geeknative.keepawake

import android.app.Activity
import android.app.Application
import android.view.WindowManager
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
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class KeepAwakeHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(KeepAwakePlugin.invoke(context, "sleep", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("sleep"))
    }

    @Test
    fun keepAwakeIsAvailableWithoutAnActivity() = runBlocking {
        val body = JSONObject(KeepAwakePlugin.invoke(context, "is_available", "{}"))
        assertTrue(body.getBoolean("data"))
    }

    @Test
    fun aContextThatIsNotAnActivityCannotActivate() = runBlocking {
        HostActivity.clearForTest()
        val body = JSONObject(KeepAwakePlugin.invoke(context, "activate", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("keep_awake_unavailable", body.getString("code"))
        val missing = JSONObject(KeepAwakePlugin.invoke(context, "deactivate", "{}"))
        assertEquals("tag_not_active", missing.getString("code"))
    }

    @Test
    fun theApplicationContextUsesTheResumedActivity() = runBlocking {
        HostActivity.install(context)
        val activity = activity()
        assertTrue(JSONObject(KeepAwakePlugin.invoke(context, "activate", "{}")).getBoolean("ok"))
        assertTrue(awake(activity))
        assertTrue(JSONObject(KeepAwakePlugin.invoke(context, "deactivate", "{}")).getBoolean("ok"))
        assertFalse(awake(activity))
    }

    @Test
    fun theScreenStaysAwakeUntilEveryTagIsReleased() = runBlocking {
        val activity = activity()
        assertTrue(JSONObject(KeepAwakePlugin.invoke(activity, "activate", "{}")).getBoolean("ok"))
        assertTrue(awake(activity))
        assertTrue(JSONObject(KeepAwakePlugin.invoke(activity, "activate", """{"tag":"video"}""")).getBoolean("ok"))

        val missing = JSONObject(KeepAwakePlugin.invoke(activity, "deactivate", """{"tag":"map"}"""))
        assertEquals("tag_not_active", missing.getString("code"))
        assertTrue(awake(activity))

        assertTrue(JSONObject(KeepAwakePlugin.invoke(activity, "deactivate", "{}")).getBoolean("ok"))
        assertTrue(awake(activity))
        assertTrue(JSONObject(KeepAwakePlugin.invoke(activity, "deactivate", """{"tag":"video"}""")).getBoolean("ok"))
        assertFalse(awake(activity))
    }

    @Test
    fun anEmptyTagIsRejected() = runBlocking {
        val activity = activity()
        for (method in listOf("activate", "deactivate")) {
            val body = JSONObject(KeepAwakePlugin.invoke(activity, method, """{"tag":""}"""))
            assertEquals(method, "invalid_argument", body.getString("code"))
        }
    }

    private fun awake(activity: Activity): Boolean =
        activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0

    private fun activity(): Activity = Robolectric.buildActivity(Activity::class.java).setup().get()
}
