package dev.geeknative.device

import android.app.Application
import android.content.pm.FeatureInfo
import android.content.res.Configuration
import android.os.Build
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowBuild
import org.robolectric.shadows.ShadowSystemClock
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DeviceHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @After
    fun resetBuild() {
        ShadowBuild.reset()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(DevicePlugin.invoke(context, "reboot", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("reboot"))
    }

    @Test
    fun infoReportsTheBuildAndAPositiveUptime() = runBlocking {
        ShadowSystemClock.advanceBy(5, TimeUnit.SECONDS)
        val body = JSONObject(DevicePlugin.invoke(context, "get_info", "{}"))
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONObject("data")
        assertEquals(Build.BRAND, data.getString("brand"))
        assertEquals(Build.MANUFACTURER, data.getString("manufacturer"))
        assertEquals(Build.MODEL, data.getString("model_name"))
        assertEquals(Build.FINGERPRINT, data.getString("os_build_fingerprint"))
        assertEquals(Build.VERSION.SDK_INT, data.getInt("platform_api_level"))
        assertTrue(data.isNull("model_id"))
        val uptime = JSONObject(DevicePlugin.invoke(context, "get_uptime", "{}"))
        assertTrue(uptime.getDouble("data") > 0)
        val maxMemory = JSONObject(DevicePlugin.invoke(context, "get_max_memory", "{}"))
        assertTrue(maxMemory.getLong("data") > 0)
    }

    @Test
    fun aGenericFingerprintIsNotADevice() = runBlocking {
        ShadowBuild.setFingerprint("generic/sdk/test:13/test")
        val body = JSONObject(DevicePlugin.invoke(context, "get_info", "{}"))
        assertFalse(body.getJSONObject("data").getBoolean("is_device"))
    }

    @Test
    fun aPhoneSizedDisplayIsAPhone() = runBlocking {
        val metrics = context.resources.displayMetrics
        metrics.widthPixels = 1080
        metrics.heightPixels = 1920
        metrics.xdpi = 400f
        metrics.ydpi = 400f
        val body = JSONObject(DevicePlugin.invoke(context, "get_device_type", "{}"))
        assertEquals("phone", body.getString("data"))
    }

    @Test
    fun televisionUiModeIsATv() = runBlocking {
        val config = context.resources.configuration
        config.uiMode = Configuration.UI_MODE_TYPE_TELEVISION
        @Suppress("DEPRECATION")
        context.resources.updateConfiguration(config, context.resources.displayMetrics)
        val body = JSONObject(DevicePlugin.invoke(context, "get_device_type", "{}"))
        assertEquals("tv", body.getString("data"))
    }

    @Test
    fun platformFeaturesFollowThePackageManager() = runBlocking {
        val blank = JSONObject(DevicePlugin.invoke(context, "has_platform_feature", """{"feature":""}"""))
        assertEquals("invalid_argument", blank.getString("code"))
        val missing = JSONObject(DevicePlugin.invoke(context, "has_platform_feature", """{"feature":"android.hardware.camera"}"""))
        assertFalse(missing.getBoolean("data"))
        val camera = FeatureInfo().apply { name = "android.hardware.camera" }
        shadowOf(context.packageManager).setSystemFeature(camera.name, true)
        shadowOf(context.packageManager).addSystemAvailableFeature(camera)
        val present = JSONObject(DevicePlugin.invoke(context, "has_platform_feature", """{"feature":"android.hardware.camera"}"""))
        assertTrue(present.getBoolean("data"))
        val names = JSONObject(DevicePlugin.invoke(context, "get_platform_features", "{}")).getJSONArray("data")
        assertEquals(1, names.length())
        assertEquals("android.hardware.camera", names.getString(0))
    }

    @Test
    fun rootStaysFalseAndSideloadingFollowsThePackageManager() = runBlocking {
        val rooted = JSONObject(DevicePlugin.invoke(context, "is_rooted_experimental", "{}"))
        assertFalse(rooted.getBoolean("data"))
        val denied = JSONObject(DevicePlugin.invoke(context, "is_sideloading_enabled", "{}"))
        assertFalse(denied.getBoolean("data"))
        shadowOf(context.packageManager).setCanRequestPackageInstalls(true)
        val allowed = JSONObject(DevicePlugin.invoke(context, "is_sideloading_enabled", "{}"))
        assertTrue(allowed.getBoolean("data"))
    }
}
