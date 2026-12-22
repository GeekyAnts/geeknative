package dev.geeknative.devtools

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ComponentTrackerTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun resetTracker() {
        ComponentTracker.setEnabled(true)
        ComponentTracker.reset()
    }

    @Test
    fun aggregatesUpdatesDurationsAndInstances() {
        ComponentTracker.record("HomeScreen", durationMs = 1.2, reason = "unknown", timestamp = 10)
        ComponentTracker.record("AppCard", instanceId = "home.welcome", durationMs = 0.3, reason = "unknown", timestamp = 11)
        ComponentTracker.record("AppCard", instanceId = "home.welcome", durationMs = 0.5, reason = "hot_reload", timestamp = 12)
        val snapshot = ComponentTracker.snapshot()
        assertEquals(3, snapshot.getLong("totalUpdates"))
        val components = snapshot.getJSONArray("components")
        val card = (0 until components.length())
            .map { components.getJSONObject(it) }
            .first { it.getString("component") == "AppCard" }
        assertEquals(2, card.getLong("updates"))
        assertEquals(0.5, card.getDouble("lastDurationMs"), 0.0)
        assertEquals(0.5, card.getDouble("maxDurationMs"), 0.0)
        assertEquals(0.4, card.getDouble("averageDurationMs"), 0.0)
        assertEquals(1, card.getLong("hotReload"))
        assertEquals(1, card.getLong("unknown"))
        val instance = card.getJSONArray("instances").getJSONObject(0)
        assertEquals("home.welcome", instance.getString("instanceId"))
        assertEquals(2, instance.getLong("updates"))
    }

    @Test
    fun pauseIgnoresEventsAndResetClearsMetrics() {
        ComponentTracker.record("SettingsScreen", durationMs = 2.0, timestamp = 1)
        ComponentTracker.pause()
        ComponentTracker.record("SettingsScreen", durationMs = 4.0, timestamp = 2)
        assertEquals(1, ComponentTracker.snapshot().getLong("totalUpdates"))
        ComponentTracker.resume()
        ComponentTracker.record("SettingsScreen", durationMs = 3.0, timestamp = 3)
        assertEquals(2, ComponentTracker.snapshot().getLong("totalUpdates"))
        ComponentTracker.reset()
        assertEquals(0, ComponentTracker.snapshot().getLong("totalUpdates"))
    }

    @Test
    fun disabledRecordingIsANoOp() {
        ComponentTracker.setEnabled(false)
        ComponentTracker.record("HomeScreen", durationMs = 1.0, timestamp = 1)
        assertEquals(0, ComponentTracker.snapshot().getLong("totalUpdates"))
    }

    @Test
    fun classifiesHotReloadOnlyForAHotSession() {
        assertEquals("unknown", UpdateReason.classify(null, hotSession = false))
        assertEquals("unknown", UpdateReason.classify("unknown", hotSession = false))
        assertEquals("state_update", UpdateReason.classify("state_update", hotSession = true))
        assertEquals("hot_reload", UpdateReason.classify(null, hotSession = true))
        assertEquals("unknown", UpdateReason.classify(null))
    }

    @Test
    fun trackDefaultsInstanceIdAndUnknownReason() {
        DevTools.track("HomeScreen")
        val snapshot = ComponentTracker.snapshot()
        val row = snapshot.getJSONArray("components").getJSONObject(0)
        assertEquals("HomeScreen", row.getString("component"))
        assertEquals(1, row.getLong("unknown"))
        assertEquals("HomeScreen", row.getJSONArray("instances").getJSONObject(0).getString("instanceId"))
    }

    @Test
    fun measureRecordsDurationAroundTheBody() {
        val value = DevTools.measure("AppCard", instanceId = "home.welcome") { 7 }
        assertEquals(7, value)
        val row = ComponentTracker.snapshot().getJSONArray("components").getJSONObject(0)
        assertEquals("AppCard", row.getString("component"))
        assertTrue(row.getDouble("lastDurationMs") >= 0.0)
    }

    @Test
    fun unknownPluginMethodIsAnErrorEnvelope() {
        val body = JSONObject(DevToolsPlugin.invoke(context, "buzz", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("buzz"))
    }
}
