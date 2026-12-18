package dev.geeknative.calendar

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.ExtendedProperties
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.TimeZone

private const val DATE_MESSAGE =
    "JSON String could not be interpreted as a date. Expected format: YYYY-MM-DD'T'HH:mm:ss.sssZ"

object CalendarPlugin {
    private val permissionGate = Mutex()
    private var waiter: CompletableDeferred<Boolean>? = null

    @JvmStatic
    fun completePermission(granted: Boolean) {
        waiter?.complete(granted)
        waiter = null
    }

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "get_calendar_permissions" -> ok(permissionJson(context))
            "request_calendar_permissions" -> requestPermissions(context)
            "get_reminders_permissions", "request_reminders_permissions" ->
                err("unavailable", "Reminders are not available")
            "get_calendars" -> getCalendars(context, payloadJson)
            "get_calendar" -> getCalendar(context, payloadJson)
            "create_calendar" -> createCalendar(context, payloadJson)
            "update_calendar" -> updateCalendar(context, payloadJson)
            "delete_calendar" -> deleteCalendar(context, payloadJson)
            "get_default_calendar_sync" -> err("unavailable", "Android does not expose a default calendar")
            "present_picker" -> err("unavailable", "The calendar picker is not available")
            "get_sources_sync" -> err("unavailable", "Android does not expose calendar sources")
            "list_events" -> listEvents(context, payloadJson, single = false)
            "list_calendar_events" -> listEvents(context, payloadJson, single = true)
            "get_event" -> getEvent(context, payloadJson)
            "create_event" -> createEvent(context, payloadJson)
            "update_event" -> updateEvent(context, payloadJson)
            "delete_event" -> deleteEvent(context, payloadJson)
            "get_occurrence_sync" -> occurrence(context, payloadJson)
            "get_attendees" -> attendees(context, payloadJson)
            "create_attendee" -> createAttendee(context, payloadJson)
            "update_attendee" -> updateAttendee(context, payloadJson)
            "delete_attendee" -> deleteAttendee(context, payloadJson)
            "add_event_with_form" -> addEventWithForm(context, payloadJson)
            "edit_event_in_calendar" -> editEvent(context, payloadJson)
            "open_event_in_calendar" -> openEvent(context, payloadJson)
            "get_extended_properties" -> extendedProperties(context, payloadJson)
            "set_extended_property" -> setExtendedProperty(context, payloadJson)
            "delete_extended_property" -> deleteExtendedProperty(context, payloadJson)
            "list_reminders", "get_reminder", "create_reminder", "update_reminder", "delete_reminder" ->
                err("unavailable", "Reminders are not available")
            else -> err("method_not_found", "Unknown calendar method '$method'")
        }
    }

    private suspend fun requestPermissions(context: Context): String {
        if (hasCalendar(context)) return ok(permissionJson(context))
        val granted = permissionGate.withLock {
            val deferred = CompletableDeferred<Boolean>()
            waiter = deferred
            val intent = Intent(context, CalendarPermissionActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            deferred.await()
        }
        return if (granted || hasCalendar(context)) ok(permissionJson(context)) else ok(permissionJson(context))
    }

    private fun getCalendars(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val entity = body.optString("entity_type", "")
        if (entity.isNotEmpty() && entity != "event" && entity != "reminder") {
            return err("invalid_payload", "Calendar entityType $entity is not supported")
        }
        if (entity == "reminder") return ok(JSONArray())
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val rows = queryCalendars(context, null) ?: return providerUnavailable()
        return ok(rows)
    }

    private fun getCalendar(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "CalendarId is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val rows = queryCalendars(context, id) ?: return providerUnavailable()
        if (rows.length() == 0) return err("not_found", "Calendar with id $id could not be found")
        return ok(rows.getJSONObject(0))
    }

    private fun createCalendar(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val entity = body.optString("entity_type", "event")
        if (entity == "reminder") return err("unavailable", "Reminders are not available")
        if (entity != "event") return err("invalid_payload", "Calendar entityType $entity is not supported")
        val source = body.optJSONObject("source")
        val accountName = source?.optString("name")?.ifEmpty { null } ?: "local"
        val accountType = when (source?.optString("source_type")) {
            "local", null, "" -> "LOCAL"
            else -> source?.optString("source_type") ?: "LOCAL"
        }
        val title = body.optString("title", accountName)
        val zone = body.optString("time_zone", TimeZone.getDefault().id)
        if (body.has("time_zone") && !body.isNull("time_zone") && zone.isEmpty()) {
            return err("invalid_payload", "Invalid time zone: $zone")
        }
        val values = ContentValues().apply {
            put(Calendars.ACCOUNT_NAME, accountName)
            put(Calendars.ACCOUNT_TYPE, accountType)
            put(Calendars.NAME, body.optString("name", title))
            put(Calendars.CALENDAR_DISPLAY_NAME, title)
            put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_OWNER)
            put(Calendars.OWNER_ACCOUNT, accountName)
            put(Calendars.VISIBLE, 1)
            put(Calendars.SYNC_EVENTS, 1)
            put(Calendars.CALENDAR_TIME_ZONE, zone)
            put(Calendars.ALLOWED_REMINDERS, "0,1,2,3,4")
            put(Calendars.ALLOWED_AVAILABILITY, "0,1,2")
            put(Calendars.ALLOWED_ATTENDEE_TYPES, "0,1,2,3")
            colorInt(body.optString("color", ""))?.let { put(Calendars.CALENDAR_COLOR, it) }
        }
        val uri = Calendars.CONTENT_URI.buildUpon()
            .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
            .appendQueryParameter(Calendars.ACCOUNT_NAME, accountName)
            .appendQueryParameter(Calendars.ACCOUNT_TYPE, accountType)
            .build()
        val inserted = try {
            context.contentResolver.insert(uri, values)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        } ?: return providerUnavailable()
        val id = ContentUris.parseId(inserted).toString()
        val rows = queryCalendars(context, id) ?: return providerUnavailable()
        if (rows.length() == 0) return err("not_found", "Calendar with id $id could not be found")
        return ok(rows.getJSONObject(0))
    }

    private fun updateCalendar(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "CalendarId is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        if (queryCalendars(context, id)?.length() == 0) return err("not_found", "Calendar with id $id could not be found")
        val values = ContentValues()
        if (body.has("title")) values.put(Calendars.CALENDAR_DISPLAY_NAME, if (body.isNull("title")) "" else body.optString("title"))
        if (body.has("name")) values.put(Calendars.NAME, if (body.isNull("name")) "" else body.optString("name"))
        if (body.has("color") && !body.isNull("color")) {
            val color = colorInt(body.optString("color")) ?: return err("invalid_payload", "Invalid color: ${body.optString("color")}")
            values.put(Calendars.CALENDAR_COLOR, color)
        }
        if (body.has("time_zone") && !body.isNull("time_zone")) {
            val zone = body.optString("time_zone")
            if (zone.isEmpty()) return err("invalid_payload", "Invalid time zone: $zone")
            values.put(Calendars.CALENDAR_TIME_ZONE, zone)
        }
        if (values.size() == 0) return ok(JSONObject.NULL)
        val updated = try {
            context.contentResolver.update(ContentUris.withAppendedId(Calendars.CONTENT_URI, id.toLong()), values, null, null)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        if (updated == 0) return err("not_allowed", "Calendar $id is immutable and cannot be modified")
        return ok(JSONObject.NULL)
    }

    private fun deleteCalendar(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "CalendarId is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val deleted = try {
            context.contentResolver.delete(ContentUris.withAppendedId(Calendars.CONTENT_URI, id.toLong()), null, null)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        if (deleted == 0) return err("not_found", "Calendar with id $id could not be found")
        return ok(JSONObject.NULL)
    }

    private fun listEvents(context: Context, payloadJson: String, single: Boolean): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val ids = if (single) {
            val id = body.optString("calendar_id", "")
            if (id.isEmpty()) return err("invalid_payload", "CalendarId is required")
            listOf(id)
        } else {
            val array = body.optJSONArray("calendar_ids") ?: return err("invalid_payload", "Missing parameter: calendar_ids")
            (0 until array.length()).map { array.optString(it) }
        }
        val start = parseDate(body.optString("start_date", "")) ?: return err("invalid_payload", DATE_MESSAGE)
        val end = parseDate(body.optString("end_date", "")) ?: return err("invalid_payload", DATE_MESSAGE)
        val rows = queryEvents(context, ids, start, end) ?: return providerUnavailable()
        return ok(rows)
    }

    private fun getEvent(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val event = readEvent(context, id) ?: return missingEvent(context, id)
        return ok(event)
    }

    private fun createEvent(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val calendarId = body.optString("calendar_id", "")
        if (calendarId.isEmpty()) return err("invalid_payload", "CalendarId is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val start = parseDate(body.optString("start_date", "")) ?: return err("invalid_payload", DATE_MESSAGE)
        val end = parseDate(body.optString("end_date", "")) ?: return err("invalid_payload", DATE_MESSAGE)
        val values = eventValues(body, start, end) ?: return err("invalid_payload", "Invalid event details")
        values.put(Events.CALENDAR_ID, calendarId.toLongOrNull() ?: return err("invalid_payload", "CalendarId is required"))
        val inserted = try {
            context.contentResolver.insert(Events.CONTENT_URI, values)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        } ?: return providerUnavailable()
        val id = ContentUris.parseId(inserted).toString()
        writeAlarms(context, id, body.optJSONArray("alarms"), start)
        val event = readEvent(context, id) ?: return err("not_found", "Event with id $id could not be found")
        return ok(event)
    }

    private fun updateEvent(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        if (readEvent(context, id) == null) return missingEvent(context, id)
        val values = ContentValues()
        if (body.has("title")) values.put(Events.TITLE, if (body.isNull("title")) "" else body.optString("title"))
        if (body.has("location")) values.put(Events.EVENT_LOCATION, if (body.isNull("location")) null else body.optString("location"))
        if (body.has("notes")) values.put(Events.DESCRIPTION, if (body.isNull("notes")) null else body.optString("notes"))
        if (body.has("availability")) {
            val name = body.optString("availability")
            values.put(Events.AVAILABILITY, availabilityInt(name) ?: return err("invalid_payload", "`$name` is not a valid availability"))
        }
        if (body.has("all_day") && !body.isNull("all_day")) values.put(Events.ALL_DAY, if (body.optBoolean("all_day")) 1 else 0)
        if (body.has("time_zone") && !body.isNull("time_zone")) {
            val zone = body.optString("time_zone")
            if (zone.isEmpty()) return err("invalid_payload", "Invalid time zone: $zone")
            values.put(Events.EVENT_TIMEZONE, zone)
        }
        if (body.has("start_date") && !body.isNull("start_date")) {
            val start = parseDate(body.optString("start_date")) ?: return err("invalid_payload", DATE_MESSAGE)
            values.put(Events.DTSTART, start)
        }
        if (body.has("end_date") && !body.isNull("end_date")) {
            val end = parseDate(body.optString("end_date")) ?: return err("invalid_payload", DATE_MESSAGE)
            values.put(Events.DTEND, end)
        }
        if (body.has("recurrence_rule")) {
            if (body.isNull("recurrence_rule")) values.put(Events.RRULE, null as String?)
            else values.put(Events.RRULE, rrule(body.optJSONObject("recurrence_rule")))
        }
        if (values.size() > 0) {
            val updated = try {
                context.contentResolver.update(ContentUris.withAppendedId(Events.CONTENT_URI, id.toLong()), values, null, null)
            } catch (error: SecurityException) {
                return permissionDenied("calendar")
            } catch (_: Exception) {
                return providerUnavailable()
            }
            if (updated == 0) return err("not_found", "Event with id $id could not be found")
        }
        if (body.has("alarms")) {
            context.contentResolver.delete(Reminders.CONTENT_URI, "${Reminders.EVENT_ID}=?", arrayOf(id))
            if (!body.isNull("alarms")) {
                val start = parseDate(body.optString("start_date", "")) ?: System.currentTimeMillis()
                writeAlarms(context, id, body.optJSONArray("alarms"), start)
            }
        }
        return ok(JSONObject.NULL)
    }

    private fun deleteEvent(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val deleted = try {
            context.contentResolver.delete(ContentUris.withAppendedId(Events.CONTENT_URI, id.toLong()), null, null)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        if (deleted == 0) return err("not_found", "Event with id $id could not be found")
        return ok(JSONObject.NULL)
    }

    private fun occurrence(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        if (body.has("instance_start_date") && !body.isNull("instance_start_date")) {
            val start = parseDate(body.optString("instance_start_date")) ?: return err("invalid_payload", DATE_MESSAGE)
            val rows = queryInstances(context, id, start, start + 2_592_000_000) ?: return providerUnavailable()
            if (rows.length() == 0) return err("not_found", "Event with id $id could not be found")
            return ok(rows.getJSONObject(0))
        }
        val event = readEvent(context, id) ?: return missingEvent(context, id)
        return ok(event)
    }

    private fun attendees(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("event_id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        if (readEvent(context, id) == null) return missingEvent(context, id)
        return ok(queryAttendees(context, id) ?: JSONArray())
    }

    private fun createAttendee(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val eventId = body.optString("event_id", "")
        if (eventId.isEmpty()) return err("invalid_payload", "Event Id is required")
        val email = body.optString("email", "")
        if (email.isEmpty()) return err("invalid_payload", "create_attendee needs an email")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        if (readEvent(context, eventId) == null) return missingEvent(context, eventId)
        val values = attendeeValues(body, eventId)
        val inserted = try {
            context.contentResolver.insert(Attendees.CONTENT_URI, values)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        } ?: return providerUnavailable()
        val id = ContentUris.parseId(inserted).toString()
        return ok(attendeeJson(id, body, email))
    }

    private fun updateAttendee(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "Missing parameter: id")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val values = ContentValues()
        if (body.has("name")) values.put(Attendees.ATTENDEE_NAME, body.optString("name"))
        if (body.has("email")) values.put(Attendees.ATTENDEE_EMAIL, body.optString("email"))
        if (body.has("role")) values.put(Attendees.ATTENDEE_RELATIONSHIP, roleInt(body.optString("role")))
        if (body.has("status")) values.put(Attendees.ATTENDEE_STATUS, statusInt(body.optString("status")))
        if (body.has("attendee_type")) values.put(Attendees.ATTENDEE_TYPE, typeInt(body.optString("attendee_type")))
        if (values.size() == 0) return ok(JSONObject.NULL)
        val updated = try {
            context.contentResolver.update(ContentUris.withAppendedId(Attendees.CONTENT_URI, id.toLong()), values, null, null)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        if (updated == 0) return err("not_found", "Attendee with id $id could not be found")
        return ok(JSONObject.NULL)
    }

    private fun deleteAttendee(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("id", "")
        if (id.isEmpty()) return err("invalid_payload", "Missing parameter: id")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val deleted = try {
            context.contentResolver.delete(ContentUris.withAppendedId(Attendees.CONTENT_URI, id.toLong()), null, null)
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        if (deleted == 0) return err("not_found", "Attendee with id $id could not be found")
        return ok(JSONObject.NULL)
    }

    private fun addEventWithForm(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val calendarId = body.optString("calendar_id", "")
        if (calendarId.isEmpty()) return err("invalid_payload", "CalendarId is required")
        val intent = Intent(Intent.ACTION_INSERT).setData(Events.CONTENT_URI)
        intent.putExtra(Events.CALENDAR_ID, calendarId.toLongOrNull())
        if (body.has("title")) intent.putExtra(Events.TITLE, body.optString("title"))
        if (body.has("notes")) intent.putExtra(Events.DESCRIPTION, body.optString("notes"))
        if (body.has("location")) intent.putExtra(Events.EVENT_LOCATION, body.optString("location"))
        parseDate(body.optString("start_date", ""))?.let { intent.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, it) }
        parseDate(body.optString("end_date", ""))?.let { intent.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, it) }
        if (body.has("all_day")) intent.putExtra(Events.ALL_DAY, body.optBoolean("all_day"))
        return launch(context, intent, body.optBoolean("start_new_activity_task", true), withId = true)
    }

    private fun editEvent(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("event_id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        val longId = id.toLongOrNull() ?: return err("not_found", "Event with id $id could not be found")
        val intent = Intent(Intent.ACTION_EDIT).setData(ContentUris.withAppendedId(Events.CONTENT_URI, longId))
        return launch(context, intent, body.optBoolean("start_new_activity_task", true), withId = true)
    }

    private fun openEvent(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("event_id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        val longId = id.toLongOrNull() ?: return err("not_found", "Event with id $id could not be found")
        val intent = Intent(Intent.ACTION_VIEW).setData(ContentUris.withAppendedId(Events.CONTENT_URI, longId))
        val launched = launch(context, intent, body.optBoolean("start_new_activity_task", true), withId = false)
        return launched
    }

    private fun launch(context: Context, intent: Intent, newTask: Boolean, withId: Boolean): String {
        if (newTask || context !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            context.startActivity(intent)
            val data = JSONObject().put("action", "done")
            if (withId) data.put("id", JSONObject.NULL)
            ok(data)
        } catch (_: Exception) {
            err("unavailable", "Calendar is not available")
        }
    }

    private fun extendedProperties(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("event_id", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val rows = JSONArray()
        val cursor = try {
            context.contentResolver.query(
                ExtendedProperties.CONTENT_URI,
                arrayOf(ExtendedProperties.NAME, ExtendedProperties.VALUE),
                "${ExtendedProperties.EVENT_ID}=?",
                arrayOf(id),
                null,
            )
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        } ?: return ok(rows)
        cursor.use {
            while (it.moveToNext()) {
                rows.put(JSONObject().put("name", it.getString(0) ?: "").put("value", it.getString(1) ?: ""))
            }
        }
        return ok(rows)
    }

    private fun setExtendedProperty(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("event_id", "")
        val name = body.optString("name", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (name.isEmpty()) return err("invalid_payload", "Missing parameter: name")
        val value = if (body.has("value")) body.optString("value") else return err("invalid_payload", "Missing parameter: value")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        if (isGoogle(context, id) && !name.startsWith("private:") && !name.startsWith("shared:")) {
            return err("invalid_payload", "On a Google account the name must start with private: or shared:")
        }
        if (name.length > 44 || value.length > 1024) {
            return err("invalid_payload", "extended property name or value exceeds Google Calendar's size limit")
        }
        val existing = try {
            context.contentResolver.query(
                ExtendedProperties.CONTENT_URI,
                arrayOf(ExtendedProperties._ID),
                "${ExtendedProperties.EVENT_ID}=? AND ${ExtendedProperties.NAME}=?",
                arrayOf(id, name),
                null,
            )
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        val values = ContentValues().apply {
            put(ExtendedProperties.EVENT_ID, id.toLongOrNull())
            put(ExtendedProperties.NAME, name)
            put(ExtendedProperties.VALUE, value)
        }
        try {
            val rowId = existing?.use { if (it.moveToFirst()) it.getLong(0) else null }
            if (rowId == null) {
                context.contentResolver.insert(ExtendedProperties.CONTENT_URI, values) ?: return providerUnavailable()
            } else {
                context.contentResolver.update(ContentUris.withAppendedId(ExtendedProperties.CONTENT_URI, rowId), values, null, null)
            }
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        return ok(JSONObject.NULL)
    }

    private fun deleteExtendedProperty(context: Context, payloadJson: String): String {
        val body = payload(payloadJson) ?: return err("invalid_payload", "payload is not JSON")
        val id = body.optString("event_id", "")
        val name = body.optString("name", "")
        if (id.isEmpty()) return err("invalid_payload", "Event Id is required")
        if (name.isEmpty()) return err("invalid_payload", "Missing parameter: name")
        if (!hasCalendar(context)) return permissionDenied("calendar")
        val deleted = try {
            context.contentResolver.delete(
                ExtendedProperties.CONTENT_URI,
                "${ExtendedProperties.EVENT_ID}=? AND ${ExtendedProperties.NAME}=?",
                arrayOf(id, name),
            )
        } catch (error: SecurityException) {
            return permissionDenied("calendar")
        } catch (_: Exception) {
            return providerUnavailable()
        }
        return ok(deleted > 0)
    }
}

class CalendarPermissionActivity : Activity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        super.onCreate(savedInstanceState)
        requestPermissions(
            arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR),
            41,
        )
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val granted = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
        CalendarPlugin.completePermission(granted)
        finish()
    }
}

private fun hasCalendar(context: Context): Boolean {
    val read = context.checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED
    val write = context.checkSelfPermission(Manifest.permission.WRITE_CALENDAR) == PackageManager.PERMISSION_GRANTED
    return read && write
}

private fun permissionJson(context: Context): JSONObject {
    val granted = hasCalendar(context)
    return JSONObject()
        .put("can_ask_again", true)
        .put("expires", "never")
        .put("granted", granted)
        .put("status", if (granted) "granted" else "undetermined")
}

private fun queryCalendars(context: Context, id: String?): JSONArray? {
    val projection = arrayOf(
        Calendars._ID,
        Calendars.CALENDAR_DISPLAY_NAME,
        Calendars.NAME,
        Calendars.CALENDAR_COLOR,
        Calendars.CALENDAR_ACCESS_LEVEL,
        Calendars.OWNER_ACCOUNT,
        Calendars.ACCOUNT_NAME,
        Calendars.ACCOUNT_TYPE,
        Calendars.CALENDAR_TIME_ZONE,
        Calendars.VISIBLE,
        Calendars.SYNC_EVENTS,
        Calendars.IS_PRIMARY,
        Calendars.ALLOWED_AVAILABILITY,
        Calendars.ALLOWED_REMINDERS,
        Calendars.ALLOWED_ATTENDEE_TYPES,
    )
    val cursor = try {
        context.contentResolver.query(
            Calendars.CONTENT_URI,
            projection,
            if (id == null) null else "${Calendars._ID}=?",
            if (id == null) null else arrayOf(id),
            null,
        )
    } catch (_: SecurityException) {
        return null
    } catch (_: Exception) {
        return null
    } ?: return JSONArray()
    val rows = JSONArray()
    cursor.use {
        while (it.moveToNext()) rows.put(calendarJson(it))
    }
    return rows
}

private fun calendarJson(cursor: android.database.Cursor): JSONObject {
    val accountName = cursor.string(Calendars.ACCOUNT_NAME) ?: "local"
    val accountType = cursor.string(Calendars.ACCOUNT_TYPE) ?: "LOCAL"
    val source = JSONObject()
        .put("name", accountName)
        .put("source_type", if (accountType == "LOCAL") "local" else accountType)
        .put("is_local_account", accountType == "LOCAL")
    return JSONObject()
        .put("id", cursor.string(Calendars._ID) ?: "")
        .put("title", cursor.string(Calendars.CALENDAR_DISPLAY_NAME) ?: "")
        .put("name", cursor.string(Calendars.NAME) ?: JSONObject.NULL)
        .put("source", source)
        .put("color", cursor.color(Calendars.CALENDAR_COLOR) ?: JSONObject.NULL)
        .put("allows_modifications", (cursor.int(Calendars.CALENDAR_ACCESS_LEVEL) ?: 0) >= Calendars.CAL_ACCESS_CONTRIBUTOR)
        .put("allowed_availabilities", availabilityNames(cursor.string(Calendars.ALLOWED_AVAILABILITY)))
        .put("allowed_reminders", reminderNames(cursor.string(Calendars.ALLOWED_REMINDERS)))
        .put("allowed_attendee_types", attendeeTypeNames(cursor.string(Calendars.ALLOWED_ATTENDEE_TYPES)))
        .put("owner_account", cursor.string(Calendars.OWNER_ACCOUNT))
        .put("time_zone", cursor.string(Calendars.CALENDAR_TIME_ZONE))
        .put("is_visible", cursor.int(Calendars.VISIBLE) == 1)
        .put("is_synced", cursor.int(Calendars.SYNC_EVENTS) == 1)
        .put("is_primary", cursor.int(Calendars.IS_PRIMARY) == 1)
        .put("access_level", accessName(cursor.int(Calendars.CALENDAR_ACCESS_LEVEL) ?: Calendars.CAL_ACCESS_NONE))
        .put("entity_type", "event")
}

private fun queryEvents(context: Context, ids: List<String>, start: Long, end: Long): JSONArray? {
    if (ids.isEmpty()) return JSONArray()
    val instances = queryInstances(context, null, start, end, ids)
    if (instances != null) return instances
    return queryEventTable(context, ids, start, end)
}

private fun queryInstances(context: Context, eventId: String?, start: Long, end: Long, calendarIds: List<String>? = null): JSONArray? {
    val builder = Instances.CONTENT_URI.buildUpon()
    ContentUris.appendId(builder, start)
    ContentUris.appendId(builder, end)
    val selection = mutableListOf<String>()
    val args = mutableListOf<String>()
    if (eventId != null) {
        selection += "${Instances.EVENT_ID}=?"
        args += eventId
    }
    if (!calendarIds.isNullOrEmpty()) {
        selection += "${Events.CALENDAR_ID} IN (${calendarIds.joinToString(",") { "?" }})"
        args += calendarIds
    }
    val cursor = try {
        context.contentResolver.query(builder.build(), eventProjection(Instances.BEGIN, Instances.END), selection.joinToString(" AND ").ifEmpty { null }, args.toTypedArray(), null)
    } catch (_: Exception) {
        return null
    } ?: return JSONArray()
    val rows = JSONArray()
    cursor.use { while (it.moveToNext()) rows.put(eventJson(it, Instances.BEGIN, Instances.END, it.string(Instances._ID))) }
    return rows
}

private fun queryEventTable(context: Context, ids: List<String>, start: Long, end: Long): JSONArray? {
    val selection = "${Events.CALENDAR_ID} IN (${ids.joinToString(",") { "?" }}) AND ${Events.DTSTART} < ? AND (${Events.DTEND} > ? OR ${Events.DTEND} IS NULL) AND ${Events.DELETED}=0"
    val args = ids + end.toString() + start.toString()
    val cursor = try {
        context.contentResolver.query(Events.CONTENT_URI, eventProjection(Events.DTSTART, Events.DTEND), selection, args.toTypedArray(), null)
    } catch (_: Exception) {
        return null
    } ?: return JSONArray()
    val rows = JSONArray()
    cursor.use { while (it.moveToNext()) rows.put(eventJson(it, Events.DTSTART, Events.DTEND, null)) }
    return rows
}

private fun readEvent(context: Context, id: String): JSONObject? {
    val cursor = try {
        context.contentResolver.query(
            ContentUris.withAppendedId(Events.CONTENT_URI, id.toLong()),
            eventProjection(Events.DTSTART, Events.DTEND),
            null,
            null,
            null,
        )
    } catch (_: Exception) {
        return null
    } ?: return null
    cursor.use {
        if (!it.moveToFirst()) return null
        val event = eventJson(it, Events.DTSTART, Events.DTEND, null)
        event.put("alarms", readAlarms(context, id))
        return event
    }
}

private fun missingEvent(context: Context, id: String): String {
    return if (readFailed(context)) providerUnavailable() else err("not_found", "Event with id $id could not be found")
}

private fun readFailed(context: Context): Boolean {
    return try {
        context.contentResolver.query(Events.CONTENT_URI, arrayOf(Events._ID), null, null, null) == null && false
    } catch (_: Exception) {
        true
    }
}

private fun eventProjection(start: String, end: String): Array<String> = arrayOf(
    Events._ID,
    Events.CALENDAR_ID,
    Events.TITLE,
    Events.EVENT_LOCATION,
    Events.DESCRIPTION,
    start,
    end,
    Events.EVENT_TIMEZONE,
    Events.EVENT_END_TIMEZONE,
    Events.ALL_DAY,
    Events.AVAILABILITY,
    Events.STATUS,
    Events.ACCESS_LEVEL,
    Events.GUESTS_CAN_MODIFY,
    Events.GUESTS_CAN_INVITE_OTHERS,
    Events.GUESTS_CAN_SEE_GUESTS,
    Events.ORGANIZER,
    Events.RRULE,
    Events.ORIGINAL_ID,
    Events.HAS_ALARM,
)

private fun eventJson(cursor: android.database.Cursor, startColumn: String, endColumn: String, instanceId: String?): JSONObject {
    val allDay = cursor.int(Events.ALL_DAY) == 1
    val start = cursor.long(startColumn) ?: 0L
    val end = cursor.long(endColumn) ?: start
    val row = JSONObject()
        .put("id", cursor.string(Events._ID) ?: "")
        .put("calendar_id", cursor.string(Events.CALENDAR_ID) ?: "")
        .put("title", cursor.string(Events.TITLE) ?: "")
        .put("location", cursor.string(Events.EVENT_LOCATION))
        .put("notes", cursor.string(Events.DESCRIPTION) ?: "")
        .put("time_zone", cursor.string(Events.EVENT_TIMEZONE))
        .put("end_time_zone", cursor.string(Events.EVENT_END_TIMEZONE))
        .put("alarms", JSONArray())
        .put("start_date", formatDate(start, allDay))
        .put("end_date", formatDate(end, allDay))
        .put("all_day", allDay)
        .put("availability", availabilityName(cursor.int(Events.AVAILABILITY) ?: Events.AVAILABILITY_BUSY))
        .put("status", eventStatusName(cursor.int(Events.STATUS) ?: Events.STATUS_CONFIRMED))
        .put("organizer_email", cursor.string(Events.ORGANIZER))
        .put("access_level", eventAccessName(cursor.int(Events.ACCESS_LEVEL)))
        .put("guests_can_modify", cursor.int(Events.GUESTS_CAN_MODIFY) == 1)
        .put("guests_can_invite_others", cursor.int(Events.GUESTS_CAN_INVITE_OTHERS) == 1)
        .put("guests_can_see_guests", cursor.int(Events.GUESTS_CAN_SEE_GUESTS) == 1)
        .put("original_id", cursor.string(Events.ORIGINAL_ID))
    val rule = parseRrule(cursor.string(Events.RRULE))
    if (rule != null) row.put("recurrence_rule", rule)
    if (instanceId != null) row.put("instance_id", instanceId)
    return row
}

private fun eventValues(body: JSONObject, start: Long, end: Long): ContentValues? {
    val allDay = body.optBoolean("all_day", false)
    val zone = if (allDay) "UTC" else body.optString("time_zone", TimeZone.getDefault().id)
    if (body.has("time_zone") && !body.isNull("time_zone") && body.optString("time_zone").isEmpty()) return null
    return ContentValues().apply {
        put(Events.TITLE, body.optString("title", ""))
        put(Events.EVENT_LOCATION, if (body.has("location")) body.optString("location") else null)
        put(Events.DESCRIPTION, body.optString("notes", ""))
        put(Events.DTSTART, start)
        put(Events.DTEND, end)
        put(Events.EVENT_TIMEZONE, zone)
        put(Events.ALL_DAY, if (allDay) 1 else 0)
        put(Events.AVAILABILITY, availabilityInt(body.optString("availability", "busy")) ?: Events.AVAILABILITY_BUSY)
        put(Events.STATUS, Events.STATUS_CONFIRMED)
        put(Events.HAS_ALARM, if ((body.optJSONArray("alarms")?.length() ?: 0) > 0) 1 else 0)
        if (body.has("end_time_zone")) put(Events.EVENT_END_TIMEZONE, body.optString("end_time_zone"))
        if (body.has("access_level")) put(Events.ACCESS_LEVEL, eventAccessInt(body.optString("access_level")))
        if (body.has("guests_can_modify")) put(Events.GUESTS_CAN_MODIFY, if (body.optBoolean("guests_can_modify")) 1 else 0)
        if (body.has("guests_can_invite_others")) put(Events.GUESTS_CAN_INVITE_OTHERS, if (body.optBoolean("guests_can_invite_others")) 1 else 0)
        if (body.has("guests_can_see_guests")) put(Events.GUESTS_CAN_SEE_GUESTS, if (body.optBoolean("guests_can_see_guests")) 1 else 0)
        rrule(body.optJSONObject("recurrence_rule"))?.let { put(Events.RRULE, it) }
    }
}

private fun writeAlarms(context: Context, eventId: String, alarms: JSONArray?, start: Long) {
    if (alarms == null) return
    for (index in 0 until alarms.length()) {
        val alarm = alarms.optJSONObject(index) ?: continue
        val minutes = when {
            alarm.has("relative_offset") -> alarm.optLong("relative_offset")
            alarm.has("absolute_date") -> {
                val absolute = parseDate(alarm.optString("absolute_date")) ?: continue
                (start - absolute) / 60000
            }
            else -> continue
        }
        val values = ContentValues().apply {
            put(Reminders.EVENT_ID, eventId.toLongOrNull())
            put(Reminders.MINUTES, minutes)
            put(Reminders.METHOD, methodInt(alarm.optString("method", "alert")))
        }
        try {
            context.contentResolver.insert(Reminders.CONTENT_URI, values)
        } catch (_: Exception) {
            return
        }
    }
}

private fun readAlarms(context: Context, eventId: String): JSONArray {
    val rows = JSONArray()
    val cursor = try {
        context.contentResolver.query(Reminders.CONTENT_URI, arrayOf(Reminders.MINUTES, Reminders.METHOD), "${Reminders.EVENT_ID}=?", arrayOf(eventId), null)
    } catch (_: Exception) {
        return rows
    } ?: return rows
    cursor.use {
        while (it.moveToNext()) {
            rows.put(JSONObject().put("relative_offset", it.getLong(0)).put("method", methodName(it.getInt(1))))
        }
    }
    return rows
}

private fun queryAttendees(context: Context, eventId: String): JSONArray? {
    val cursor = try {
        context.contentResolver.query(
            Attendees.CONTENT_URI,
            arrayOf(Attendees._ID, Attendees.ATTENDEE_NAME, Attendees.ATTENDEE_EMAIL, Attendees.ATTENDEE_RELATIONSHIP, Attendees.ATTENDEE_STATUS, Attendees.ATTENDEE_TYPE),
            "${Attendees.EVENT_ID}=?",
            arrayOf(eventId),
            null,
        )
    } catch (_: Exception) {
        return null
    } ?: return JSONArray()
    val rows = JSONArray()
    cursor.use {
        while (it.moveToNext()) {
            rows.put(
                JSONObject()
                    .put("id", it.getString(0))
                    .put("name", it.getString(1) ?: "")
                    .put("email", it.getString(2))
                    .put("role", roleName(it.getInt(3)))
                    .put("status", statusName(it.getInt(4)))
                    .put("attendee_type", typeName(it.getInt(5))),
            )
        }
    }
    return rows
}

private fun attendeeValues(body: JSONObject, eventId: String): ContentValues = ContentValues().apply {
    put(Attendees.EVENT_ID, eventId.toLongOrNull())
    put(Attendees.ATTENDEE_EMAIL, body.optString("email"))
    put(Attendees.ATTENDEE_NAME, body.optString("name", ""))
    put(Attendees.ATTENDEE_RELATIONSHIP, roleInt(body.optString("role", "attendee")))
    put(Attendees.ATTENDEE_STATUS, statusInt(body.optString("status", "invited")))
    put(Attendees.ATTENDEE_TYPE, typeInt(body.optString("attendee_type", "required")))
}

private fun attendeeJson(id: String, body: JSONObject, email: String): JSONObject = JSONObject()
    .put("id", id)
    .put("name", body.optString("name", ""))
    .put("email", email)
    .put("role", body.optString("role", "attendee"))
    .put("status", body.optString("status", "invited"))
    .put("attendee_type", body.optString("attendee_type", "required"))

private fun isGoogle(context: Context, eventId: String): Boolean {
    val event = try {
        context.contentResolver.query(ContentUris.withAppendedId(Events.CONTENT_URI, eventId.toLong()), arrayOf(Events.CALENDAR_ID), null, null, null)
    } catch (_: Exception) {
        return false
    } ?: return false
    val calendarId = event.use { if (it.moveToFirst()) it.getString(0) else null } ?: return false
    val calendar = try {
        context.contentResolver.query(ContentUris.withAppendedId(Calendars.CONTENT_URI, calendarId.toLong()), arrayOf(Calendars.ACCOUNT_TYPE), null, null, null)
    } catch (_: Exception) {
        return false
    } ?: return false
    return calendar.use { it.moveToFirst() && it.getString(0) == "com.google" }
}

private fun rrule(rule: JSONObject?): String? {
    if (rule == null) return null
    val frequency = rule.optString("frequency", "").uppercase()
    if (frequency.isEmpty()) return null
    val parts = mutableListOf("FREQ=$frequency")
    if (rule.has("interval")) parts += "INTERVAL=${rule.optInt("interval")}"
    if (rule.has("occurrence")) parts += "COUNT=${rule.optInt("occurrence")}"
    if (rule.has("end_date")) {
        val date = parseDate(rule.optString("end_date"))
        if (date != null) parts += "UNTIL=${DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC).format(Instant.ofEpochMilli(date))}"
    }
    return parts.joinToString(";")
}

private fun parseRrule(value: String?): JSONObject? {
    if (value.isNullOrEmpty()) return null
    val rule = JSONObject()
    for (part in value.split(";")) {
        val bits = part.split("=", limit = 2)
        if (bits.size != 2) continue
        when (bits[0]) {
            "FREQ" -> rule.put("frequency", bits[1].lowercase())
            "INTERVAL" -> rule.put("interval", bits[1].toIntOrNull() ?: 1)
            "COUNT" -> rule.put("occurrence", bits[1].toIntOrNull() ?: 1)
            "UNTIL" -> rule.put("end_date", untilDate(bits[1]))
        }
    }
    return if (rule.has("frequency")) rule else null
}

private fun untilDate(value: String): String {
    val plain = value.removeSuffix("Z")
    return if (plain.length >= 15) {
        "${plain.substring(0, 4)}-${plain.substring(4, 6)}-${plain.substring(6, 8)}T${plain.substring(9, 11)}:${plain.substring(11, 13)}:${plain.substring(13, 15)}.000Z"
    } else {
        value
    }
}

private fun parseDate(value: String): Long? {
    if (value.length == 10) {
        return try {
            LocalDate.parse(value).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }
    if (value.length < 20 || value.getOrNull(10) != 'T') return null
    return try {
        Instant.parse(value).toEpochMilli()
    } catch (_: Exception) {
        null
    }
}

private fun formatDate(millis: Long, allDay: Boolean): String {
    val instant = Instant.ofEpochMilli(millis)
    if (allDay) return instant.atOffset(ZoneOffset.UTC).toLocalDate().toString()
    return DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC).format(instant)
}

private fun colorInt(hex: String): Int? {
    val text = hex.removePrefix("#")
    val value = text.toLongOrNull(16) ?: return null
    return when (text.length) {
        6 -> (0xFF000000 or value).toInt()
        8 -> value.toInt()
        else -> null
    }
}

private fun formatColor(color: Int): String = String.format("#%06X", 0xFFFFFF and color)

private fun accessName(value: Int): String = when (value) {
    Calendars.CAL_ACCESS_CONTRIBUTOR -> "contributor"
    Calendars.CAL_ACCESS_EDITOR -> "editor"
    Calendars.CAL_ACCESS_FREEBUSY -> "freebusy"
    Calendars.CAL_ACCESS_NONE -> "none"
    Calendars.CAL_ACCESS_OVERRIDE -> "override"
    Calendars.CAL_ACCESS_OWNER -> "owner"
    Calendars.CAL_ACCESS_READ -> "read"
    Calendars.CAL_ACCESS_RESPOND -> "respond"
    Calendars.CAL_ACCESS_ROOT -> "root"
    else -> "none"
}

private fun availabilityNames(raw: String?): JSONArray {
    val rows = JSONArray()
    for (part in (raw ?: "").split(",")) {
        when (part.trim()) {
            "0" -> rows.put("busy")
            "1" -> rows.put("free")
            "2" -> rows.put("tentative")
        }
    }
    if (rows.length() == 0) {
        rows.put("busy")
        rows.put("free")
        rows.put("tentative")
    }
    return rows
}

private fun reminderNames(raw: String?): JSONArray {
    val rows = JSONArray()
    for (part in (raw ?: "").split(",")) {
        methodName(part.trim().toIntOrNull() ?: continue).let { rows.put(it) }
    }
    return rows
}

private fun attendeeTypeNames(raw: String?): JSONArray {
    val rows = JSONArray()
    for (part in (raw ?: "").split(",")) {
        rows.put(typeName(part.trim().toIntOrNull() ?: continue))
    }
    return rows
}

private fun availabilityInt(name: String): Int? = when (name) {
    "busy" -> Events.AVAILABILITY_BUSY
    "free" -> Events.AVAILABILITY_FREE
    "tentative" -> Events.AVAILABILITY_TENTATIVE
    "" -> Events.AVAILABILITY_BUSY
    else -> null
}

private fun availabilityName(value: Int): String = when (value) {
    Events.AVAILABILITY_FREE -> "free"
    Events.AVAILABILITY_TENTATIVE -> "tentative"
    else -> "busy"
}

private fun eventStatusName(value: Int): String = when (value) {
    Events.STATUS_TENTATIVE -> "tentative"
    Events.STATUS_CANCELED -> "canceled"
    else -> "confirmed"
}

private fun eventAccessName(value: Int?): String = when (value) {
    Events.ACCESS_CONFIDENTIAL -> "confidential"
    Events.ACCESS_PRIVATE -> "private"
    Events.ACCESS_PUBLIC -> "public"
    else -> "default"
}

private fun eventAccessInt(name: String): Int = when (name) {
    "confidential" -> Events.ACCESS_CONFIDENTIAL
    "private" -> Events.ACCESS_PRIVATE
    "public" -> Events.ACCESS_PUBLIC
    else -> Events.ACCESS_DEFAULT
}

private fun methodInt(name: String): Int = when (name) {
    "alarm" -> Reminders.METHOD_ALARM
    "email" -> Reminders.METHOD_EMAIL
    "sms" -> Reminders.METHOD_SMS
    "default" -> Reminders.METHOD_DEFAULT
    else -> Reminders.METHOD_ALERT
}

private fun methodName(value: Int): String = when (value) {
    Reminders.METHOD_ALARM -> "alarm"
    Reminders.METHOD_EMAIL -> "email"
    Reminders.METHOD_SMS -> "sms"
    Reminders.METHOD_DEFAULT -> "default"
    else -> "alert"
}

private fun roleInt(name: String): Int = when (name) {
    "organizer" -> Attendees.RELATIONSHIP_ORGANIZER
    "performer" -> Attendees.RELATIONSHIP_PERFORMER
    "speaker" -> Attendees.RELATIONSHIP_SPEAKER
    "none" -> Attendees.RELATIONSHIP_NONE
    else -> Attendees.RELATIONSHIP_ATTENDEE
}

private fun roleName(value: Int): String = when (value) {
    Attendees.RELATIONSHIP_ORGANIZER -> "organizer"
    Attendees.RELATIONSHIP_PERFORMER -> "performer"
    Attendees.RELATIONSHIP_SPEAKER -> "speaker"
    Attendees.RELATIONSHIP_NONE -> "none"
    else -> "attendee"
}

private fun statusInt(name: String): Int = when (name) {
    "accepted" -> Attendees.ATTENDEE_STATUS_ACCEPTED
    "declined" -> Attendees.ATTENDEE_STATUS_DECLINED
    "invited" -> Attendees.ATTENDEE_STATUS_INVITED
    "tentative" -> Attendees.ATTENDEE_STATUS_TENTATIVE
    "none" -> Attendees.ATTENDEE_STATUS_NONE
    else -> Attendees.ATTENDEE_STATUS_INVITED
}

private fun statusName(value: Int): String = when (value) {
    Attendees.ATTENDEE_STATUS_ACCEPTED -> "accepted"
    Attendees.ATTENDEE_STATUS_DECLINED -> "declined"
    Attendees.ATTENDEE_STATUS_INVITED -> "invited"
    Attendees.ATTENDEE_STATUS_TENTATIVE -> "tentative"
    Attendees.ATTENDEE_STATUS_NONE -> "none"
    else -> "invited"
}

private fun typeInt(name: String): Int = when (name) {
    "optional" -> Attendees.TYPE_OPTIONAL
    "resource" -> Attendees.TYPE_RESOURCE
    "none" -> Attendees.TYPE_NONE
    else -> Attendees.TYPE_REQUIRED
}

private fun typeName(value: Int): String = when (value) {
    Attendees.TYPE_OPTIONAL -> "optional"
    Attendees.TYPE_RESOURCE -> "resource"
    Attendees.TYPE_NONE -> "none"
    else -> "required"
}

private fun android.database.Cursor.string(column: String): String? {
    val index = getColumnIndex(column)
    if (index < 0 || isNull(index)) return null
    return getString(index)
}

private fun android.database.Cursor.int(column: String): Int? {
    val index = getColumnIndex(column)
    if (index < 0 || isNull(index)) return null
    return getInt(index)
}

private fun android.database.Cursor.long(column: String): Long? {
    val index = getColumnIndex(column)
    if (index < 0 || isNull(index)) return null
    return getLong(index)
}

private fun android.database.Cursor.color(column: String): String? {
    val value = int(column) ?: return null
    return formatColor(value)
}

private fun payload(raw: String): JSONObject? {
    return try {
        val value = JSONObject(raw)
        value
    } catch (_: Exception) {
        null
    }
}

private fun permissionDenied(kind: String): String =
    err("permission_denied", "$kind permission is required to do this operation")

private fun providerUnavailable(): String = err("unavailable", "Calendar provider is not available")

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
