package dev.geeknative.calendar

import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CalendarPluginTest {
    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(CalendarPlugin.invoke(context, "draft", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
    }

    @Test
    fun remindersAreUnavailable() = runBlocking {
        val body = JSONObject(CalendarPlugin.invoke(context, "get_reminders_permissions", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
    }

    @Test
    fun defaultCalendarIsUnavailable() = runBlocking {
        val body = JSONObject(CalendarPlugin.invoke(context, "get_default_calendar_sync", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
    }

    @Test
    fun readingWithoutPermissionIsDenied() = runBlocking {
        val body = JSONObject(CalendarPlugin.invoke(context, "get_calendars", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("permission_denied", body.getString("code"))
    }

    @Test
    fun badJsonIsInvalidPayload() = runBlocking {
        val body = JSONObject(CalendarPlugin.invoke(context, "get_calendar", "{"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
    }

    @Test
    fun createAttendeeNeedsAnEmail() = runBlocking {
        val body = JSONObject(
            CalendarPlugin.invoke(context, "create_attendee", """{"event_id":"1","name":"Ada"}"""),
        )
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
        assertTrue(body.getString("message").contains("email"))
    }

    @Test
    fun permissionReadIsAnEnvelope() = runBlocking {
        val body = JSONObject(CalendarPlugin.invoke(context, "get_calendar_permissions", "{}"))
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONObject("data")
        assertEquals("never", data.getString("expires"))
        assertTrue(data.has("granted"))
        assertTrue(data.has("status"))
        assertTrue(data.has("can_ask_again"))
    }
}
