package dev.geeknative.battery

import android.app.Application
import android.content.Intent
import android.os.BatteryManager
import android.os.PowerManager
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class BatteryHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(BatteryPlugin.invoke(context, "charge_now", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("charge_now"))
    }

    @Test
    fun batteryIsAvailable() = runBlocking {
        val body = JSONObject(BatteryPlugin.invoke(context, "is_available", "{}"))
        assertTrue(body.getBoolean("ok"))
        assertTrue(body.getBoolean("data"))
    }

    @Test
    fun noStickyIntentIsUnavailable() = runBlocking {
        val level = JSONObject(BatteryPlugin.invoke(context, "get_battery_level", "{}"))
        assertEquals(-1.0, level.getDouble("data"), 0.0)
        val state = JSONObject(BatteryPlugin.invoke(context, "get_battery_state", "{}"))
        assertEquals("unknown", state.getString("data"))
    }

    @Test
    fun stickyBatteryReportsPowerState() = runBlocking {
        val intent = Intent(Intent.ACTION_BATTERY_CHANGED).apply {
            putExtra(BatteryManager.EXTRA_LEVEL, 50)
            putExtra(BatteryManager.EXTRA_SCALE, 100)
            putExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_CHARGING)
        }
        @Suppress("DEPRECATION")
        context.sendStickyBroadcast(intent)
        val power = context.getSystemService(PowerManager::class.java)
        shadowOf(power).setIsPowerSaveMode(true)
        shadowOf(power).setIgnoringBatteryOptimizations(context.packageName, false)

        val body = JSONObject(BatteryPlugin.invoke(context, "get_power_state", "{}"))
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONObject("data")
        assertEquals(0.5, data.getDouble("battery_level"), 0.001)
        assertEquals("charging", data.getString("battery_state"))
        assertTrue(data.getBoolean("low_power_mode"))

        val optimizing = JSONObject(BatteryPlugin.invoke(context, "is_battery_optimization_enabled", "{}"))
        assertTrue(optimizing.getBoolean("data"))

        shadowOf(power).setIgnoringBatteryOptimizations(context.packageName, true)
        val ignored = JSONObject(BatteryPlugin.invoke(context, "is_battery_optimization_enabled", "{}"))
        assertFalse(ignored.getBoolean("data"))
    }
}
