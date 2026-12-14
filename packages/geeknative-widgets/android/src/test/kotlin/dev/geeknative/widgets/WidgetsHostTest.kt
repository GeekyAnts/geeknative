package dev.geeknative.widgets

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WidgetsHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun clearStore() {
        context.applicationInfo.targetSdkVersion = 35
        context.getSharedPreferences(WidgetsPlugin.PREFS, Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(WidgetsPlugin.invoke(context, "charge_now", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("charge_now"))
    }

    @Test
    fun timelinesAndLiveActivitiesAreUnavailable() = runBlocking {
        val timeline = JSONObject(WidgetsPlugin.invoke(context, "update_timeline", """{"name":"Counter","entries":[]}"""))
        assertEquals("unavailable", timeline.getString("code"))
        val read = JSONObject(WidgetsPlugin.invoke(context, "get_timeline", """{"name":"Counter"}"""))
        assertEquals("unavailable", read.getString("code"))
        val config = JSONObject(WidgetsPlugin.invoke(context, "set_configuration_parameter_enum", """{"name":"Counter","parameter_name":"city"}"""))
        assertEquals("unavailable", config.getString("code"))
        val start = JSONObject(WidgetsPlugin.invoke(context, "start", """{"name":"Delivery","props":{}}"""))
        assertEquals("unavailable", start.getString("code"))
        assertTrue(start.getString("message").contains("Live Activities"))
    }

    @Test
    fun snapshotIsStoredAndTheDirectoryExists() = runBlocking {
        val created = JSONObject(WidgetsPlugin.invoke(context, "create_widget", """{"name":"Counter","initial_props":{"count":0}}"""))
        assertTrue(created.getBoolean("ok"))
        assertTrue(created.isNull("data"))

        val snapshot = JSONObject(WidgetsPlugin.invoke(context, "update_snapshot", """{"name":"Counter","props":{"count":5}}"""))
        assertTrue(snapshot.getBoolean("ok"))
        val stored = context.getSharedPreferences(WidgetsPlugin.PREFS, Context.MODE_PRIVATE)
            .getString("widget.Counter.snapshot", null)
        assertEquals(5, JSONObject(checkNotNull(stored)).getInt("count"))

        val reload = JSONObject(WidgetsPlugin.invoke(context, "reload", """{"name":"Counter"}"""))
        assertTrue(reload.getBoolean("ok"))

        val directory = JSONObject(WidgetsPlugin.invoke(context, "widgets_directory", "{}"))
        assertTrue(directory.getBoolean("ok"))
        assertTrue(directory.getString("data").startsWith("file:"))

        val bad = JSONObject(WidgetsPlugin.invoke(context, "update_snapshot", "{}"))
        assertEquals("invalid_payload", bad.getString("code"))
    }

    @Test
    fun postNeedsPermissionThenUpdatesAndCancels() = runBlocking {
        val early = JSONObject(WidgetsPlugin.invoke(context, "post", """{"name":"Order","props":{"status":"Preparing"}}"""))
        assertEquals("missing_layout", early.getString("code"))

        val created = JSONObject(WidgetsPlugin.invoke(context, "create_custom_notification", """{"name":"Order"}"""))
        assertTrue(created.getBoolean("ok"))

        val denied = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","title":"Order","text":"Preparing"}}""",
        ))
        assertEquals("permission_denied", denied.getString("code"))

        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)

        val color = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","color":"blue"}}""",
        ))
        assertEquals("invalid_payload", color.getString("code"))
        assertTrue(color.getString("message").contains("#RRGGBB"))

        val channel = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","channel_id":"missing"}}""",
        ))
        assertEquals("invalid_payload", channel.getString("code"))
        assertTrue(channel.getString("message").contains("missing"))

        val icon = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","small_icon":"does_not_exist_icon"}}""",
        ))
        assertEquals("invalid_payload", icon.getString("code"))

        val posted = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","title":"Order","text":"Preparing","color":"#336699"}}""",
        ))
        assertTrue(posted.getBoolean("ok"))
        assertEquals("order-1", posted.getJSONObject("data").getString("id"))
        assertEquals("Preparing", posted.getJSONObject("data").getJSONObject("props").getString("status"))

        val fetched = JSONObject(WidgetsPlugin.invoke(context, "get", """{"name":"Order","id":"order-1"}"""))
        assertEquals("order-1", fetched.getJSONObject("data").getString("id"))
        val props = JSONObject(WidgetsPlugin.invoke(context, "get_props", """{"id":"order-1"}"""))
        assertEquals("Preparing", props.getJSONObject("data").getString("status"))
        val active = JSONObject(WidgetsPlugin.invoke(context, "get_active", """{"name":"Order"}"""))
        assertEquals(1, active.getJSONArray("data").length())

        val updated = JSONObject(WidgetsPlugin.invoke(
            context,
            "update_notification",
            """{"id":"order-1","props":{"status":"Delivered"},"options":{"text":"Delivered"}}""",
        ))
        assertTrue(updated.getBoolean("ok"))
        val next = JSONObject(WidgetsPlugin.invoke(context, "get_props", """{"id":"order-1"}"""))
        assertEquals("Delivered", next.getJSONObject("data").getString("status"))

        val cancelled = JSONObject(WidgetsPlugin.invoke(context, "cancel", """{"id":"order-1"}"""))
        assertTrue(cancelled.getBoolean("ok"))
        val gone = JSONObject(WidgetsPlugin.invoke(context, "get_props", """{"id":"order-1"}"""))
        assertEquals("not_found", gone.getString("code"))
        val empty = JSONObject(WidgetsPlugin.invoke(context, "get", """{"name":"Order","id":"order-1"}"""))
        assertTrue(empty.isNull("data"))

        val manager = context.getSystemService(NotificationManager::class.java)
        shadowOf(manager).setNotificationsEnabled(false)
        val blocked = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-2"}}""",
        ))
        assertEquals("not_allowed", blocked.getString("code"))
    }
}
