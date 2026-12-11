package dev.geeknative.brightness

import android.app.Activity
import android.app.AppOpsManager
import android.app.Application
import android.os.Process
import android.provider.Settings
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
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class BrightnessHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(BrightnessPlugin.invoke(context, "dim_screen", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("dim_screen"))
    }

    @Test
    fun aContextThatIsNotAnActivityCannotChangeTheWindow() = runBlocking {
        for (method in listOf("get_brightness", "set_brightness", "is_using_system_brightness", "restore_system_brightness")) {
            val payload = if (method == "set_brightness") """{"brightness":0.4}""" else "{}"
            val body = JSONObject(BrightnessPlugin.invoke(context, method, payload))
            assertFalse(method, body.getBoolean("ok"))
            assertEquals(method, "brightness_unavailable", body.getString("code"))
        }
    }

    @Test
    fun theActivityWindowKeepsAnAppBrightness() = runBlocking {
        val activity = activity()
        val set = JSONObject(BrightnessPlugin.invoke(activity, "set_brightness", """{"brightness":0.4}"""))
        assertTrue(set.getBoolean("ok"))
        val level = JSONObject(BrightnessPlugin.invoke(activity, "get_brightness", "{}"))
        assertEquals(0.4, level.getDouble("data"), 0.001)
        val following = JSONObject(BrightnessPlugin.invoke(activity, "is_using_system_brightness", "{}"))
        assertFalse(following.getBoolean("data"))

        val restored = JSONObject(BrightnessPlugin.invoke(activity, "restore_system_brightness", "{}"))
        assertTrue(restored.getBoolean("ok"))
        val usingSystem = JSONObject(BrightnessPlugin.invoke(activity, "is_using_system_brightness", "{}"))
        assertTrue(usingSystem.getBoolean("data"))
        assertEquals(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE, activity.window.attributes.screenBrightness)
    }

    @Test
    fun aWindowFollowingTheSystemReadsTheSystemLevel() = runBlocking {
        Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128)
        val activity = activity()
        val level = JSONObject(BrightnessPlugin.invoke(activity, "get_brightness", "{}"))
        assertEquals(128 / 255.0, level.getDouble("data"), 0.001)
    }

    @Test
    fun aLevelOutsideZeroToOneIsRejected() = runBlocking {
        val activity = activity()
        val missing = JSONObject(BrightnessPlugin.invoke(activity, "set_brightness", "{}"))
        assertEquals("invalid_argument", missing.getString("code"))
        val high = JSONObject(BrightnessPlugin.invoke(activity, "set_system_brightness", """{"brightness":1.5}"""))
        assertEquals("invalid_argument", high.getString("code"))
        val badMode = JSONObject(BrightnessPlugin.invoke(activity, "set_system_brightness_mode", """{"mode":"dim"}"""))
        assertEquals("invalid_argument", badMode.getString("code"))
    }

    @Test
    fun systemWritesNeedWriteSettings() = runBlocking {
        val activity = activity()
        denyWriteSettings(activity)
        val permission = JSONObject(BrightnessPlugin.invoke(activity, "get_permission", "{}"))
        assertEquals("denied", permission.getString("data"))
        val requested = JSONObject(BrightnessPlugin.invoke(activity, "request_permission", "{}"))
        assertEquals("denied", requested.getString("data"))
        val next = shadowOf(activity).nextStartedActivity
        assertEquals(Settings.ACTION_MANAGE_WRITE_SETTINGS, next.action)
        val write = JSONObject(BrightnessPlugin.invoke(activity, "set_system_brightness", """{"brightness":0.4}"""))
        assertEquals("permission_denied", write.getString("code"))
        val mode = JSONObject(BrightnessPlugin.invoke(activity, "get_system_brightness_mode", "{}"))
        assertEquals("permission_denied", mode.getString("code"))
    }

    @Test
    fun grantedWriteSettingsStoresTheSystemLevelAndManualMode() = runBlocking {
        val activity = activity()
        allowWriteSettings(activity)
        val permission = JSONObject(BrightnessPlugin.invoke(activity, "get_permission", "{}"))
        assertEquals("granted", permission.getString("data"))

        val set = JSONObject(BrightnessPlugin.invoke(activity, "set_system_brightness", """{"brightness":0.4}"""))
        assertTrue(set.getBoolean("ok"))
        val stored = Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
        assertEquals(102, stored)
        val mode = JSONObject(BrightnessPlugin.invoke(activity, "get_system_brightness_mode", "{}"))
        assertEquals("manual", mode.getString("data"))

        val automatic = JSONObject(BrightnessPlugin.invoke(activity, "set_system_brightness_mode", """{"mode":"automatic"}"""))
        assertTrue(automatic.getBoolean("ok"))
        val read = JSONObject(BrightnessPlugin.invoke(activity, "get_system_brightness_mode", "{}"))
        assertEquals("automatic", read.getString("data"))
        val level = JSONObject(BrightnessPlugin.invoke(activity, "get_system_brightness", "{}"))
        assertEquals(102 / 255.0, level.getDouble("data"), 0.001)
    }

    private fun activity(): Activity = Robolectric.buildActivity(Activity::class.java).setup().get()

    private fun allowWriteSettings(activity: Activity) {
        setWriteSettingsMode(activity, AppOpsManager.MODE_ALLOWED)
    }

    private fun denyWriteSettings(activity: Activity) {
        setWriteSettingsMode(activity, AppOpsManager.MODE_IGNORED)
    }

    private fun setWriteSettingsMode(activity: Activity, mode: Int) {
        val appOps = activity.getSystemService(AppOpsManager::class.java)
        shadowOf(appOps).setMode(
            AppOpsManager.OPSTR_WRITE_SETTINGS,
            Process.myUid(),
            activity.packageName,
            mode,
        )
    }
}
