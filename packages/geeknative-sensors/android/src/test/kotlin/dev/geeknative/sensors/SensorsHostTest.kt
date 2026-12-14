package dev.geeknative.sensors

import android.app.Application
import android.hardware.Sensor
import android.hardware.SensorManager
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
import org.robolectric.shadows.ShadowSensor

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SensorsHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(SensorsPlugin.invoke(context, "charge_now", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("charge_now"))
    }

    @Test
    fun missingAccelerometerIsUnavailable() = runBlocking {
        val available = JSONObject(SensorsPlugin.invoke(context, "accelerometer_is_available", "{}"))
        assertTrue(available.getBoolean("ok"))
        assertFalse(available.getBoolean("data"))

        val listen = JSONObject(SensorsPlugin.invoke(context, "accelerometer_add_listener", "{}"))
        assertFalse(listen.getBoolean("ok"))
        assertEquals("unavailable", listen.getString("code"))
    }

    @Test
    fun stepHistoryIsUnavailable() = runBlocking {
        val backwards = JSONObject(SensorsPlugin.invoke(context, "pedometer_get_step_count", """{"start":5,"end":1}"""))
        assertFalse(backwards.getBoolean("ok"))
        assertEquals("invalid_range", backwards.getString("code"))

        val history = JSONObject(SensorsPlugin.invoke(context, "pedometer_get_step_count", """{"start":1,"end":5}"""))
        assertFalse(history.getBoolean("ok"))
        assertEquals("unavailable", history.getString("code"))
    }

    @Test
    fun lightSensorWithoutHardwareIsUnavailable() = runBlocking {
        val listen = JSONObject(SensorsPlugin.invoke(context, "light_sensor_add_listener", "{}"))
        assertFalse(listen.getBoolean("ok"))
        assertEquals("unavailable", listen.getString("code"))
    }

    @Test
    @Suppress("DEPRECATION")
    fun accelerometerReportsWhenTheSensorExists() = runBlocking {
        val manager = context.getSystemService(SensorManager::class.java)
        shadowOf(manager).addSensor(ShadowSensor.newInstance(Sensor.TYPE_ACCELEROMETER))
        val available = JSONObject(SensorsPlugin.invoke(context, "accelerometer_is_available", "{}"))
        assertTrue(available.getBoolean("ok"))
        assertTrue(available.getBoolean("data"))
    }
}
