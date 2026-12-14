package dev.geeknative.widgets

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * Host plugin for `geeknative_widgets`. One `invoke` entry, same JSON envelope as a native module.
 * This mirrors expo-widgets: snapshots and custom notifications on Android, and `unavailable` for iOS-only calls.
 */
object WidgetsPlugin {
    const val PREFS = "dev.geeknative.widgets"
    private const val DEFAULT_CHANNEL = "expo_widgets_notifications"
    private val IDENTIFIER = Regex("^[A-Za-z_][A-Za-z0-9_]*$")
    private val COLOR = Regex("^#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$")

    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return try {
            when (method) {
                "create_widget" -> createWidget(context, payloadJson)
                "reload" -> reload(context, payloadJson)
                "update_snapshot" -> updateSnapshot(context, payloadJson)
                "update_timeline", "get_timeline" -> err("unavailable", "Widget timelines are not available on Android")
                "set_configuration_parameter_enum" -> err("unavailable", "Widget configuration is not available on Android")
                "widgets_directory" -> widgetsDirectory(context)
                "create_live_activity", "are_activities_enabled", "start", "get_instances", "update", "end", "get_id", "get_push_token" ->
                    err("unavailable", "Live Activities are not available on Android")
                "create_custom_notification" -> createNotification(context, payloadJson)
                "post" -> post(context, payloadJson)
                "get" -> getNotification(context, payloadJson)
                "get_active" -> getActive(context, payloadJson)
                "get_props" -> getProps(context, payloadJson)
                "update_notification" -> updateNotification(context, payloadJson)
                "cancel" -> cancel(context, payloadJson)
                "cancel_all" -> cancelAll(context, payloadJson)
                else -> err("method_not_found", "Unknown widgets method '$method'")
            }
        } catch (error: Exception) {
            err("internal", error.message ?: "widgets failed")
        }
    }

    private fun createWidget(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val props = when (val field = objectField(body, "initial_props")) {
            ObjectField.Invalid -> return propsError("initial_props")
            ObjectField.Missing -> null
            is ObjectField.Value -> field.json
        }
        prefs(context).edit().putBoolean(widget(name, "registered"), true).apply {
            if (props == null) remove(widget(name, "initial_props"))
            else putString(widget(name, "initial_props"), props.toString())
        }.commit()
        return ok(null)
    }

    private fun reload(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        if (name.isEmpty()) return invalidName()
        val manager = AppWidgetManager.getInstance(context)
        val query = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
        val receivers = if (Build.VERSION.SDK_INT >= 33) {
            context.packageManager.queryBroadcastReceivers(
                query,
                PackageManager.ResolveInfoFlags.of(PackageManager.GET_META_DATA.toLong()),
            )
        } else {
            @Suppress("DEPRECATION")
            context.packageManager.queryBroadcastReceivers(query, PackageManager.GET_META_DATA)
        }
        for (info in receivers) {
            val activity = info.activityInfo ?: continue
            if (activity.packageName != context.packageName) continue
            val component = ComponentName(activity.packageName, activity.name)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isEmpty()) continue
            val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
            }
            context.sendBroadcast(intent)
        }
        return ok(null)
    }

    private fun updateSnapshot(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val props = body.optJSONObject("props") ?: return propsError("props")
        prefs(context).edit().putString(widget(name, "snapshot"), props.toString()).commit()
        reload(context, JSONObject().put("name", name).toString())
        return ok(null)
    }

    private fun widgetsDirectory(context: Context): String {
        val dir = File(context.filesDir, "widgets")
        if (!dir.isDirectory && !dir.mkdirs()) return err("unavailable", "Could not create the widgets directory")
        return ok(dir.toURI().toString())
    }

    private fun createNotification(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val names = factories(context)
        if (!names.contains(name)) names.put(name)
        prefs(context).edit().putString("notification.factories", names.toString()).commit()
        return ok(null)
    }

    private fun post(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        if (!factoryRegistered(context, name)) {
            return err("missing_layout", "post needs create_custom_notification first")
        }
        val props = body.optJSONObject("props") ?: return propsError("props")
        val denied = notificationGate(context)
        if (denied != null) return denied
        val options = when (val field = objectField(body, "options")) {
            ObjectField.Invalid -> return err("invalid_payload", "options must be an object")
            ObjectField.Missing -> null
            is ObjectField.Value -> field.json
        }
        val id = if (options == null || !options.has("id") || options.isNull("id")) {
            UUID.randomUUID().toString()
        } else {
            options.get("id") as? String ?: return err("invalid_payload", "id must be a string")
        }
        if (id.isEmpty()) return err("invalid_payload", "id is required")
        val previous = readItem(context, id)
        val stored = resolve(context, name, id, props, options, previous)
            ?: return err("invalid_payload", "options must be an object")
        val failure = validate(context, stored)
        if (failure != null) return failure
        publish(context, stored)
        writeItem(context, stored)
        return ok(notificationJson(stored))
    }

    private fun getNotification(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        if (!factoryRegistered(context, name)) {
            return err("missing_layout", "get needs create_custom_notification first")
        }
        val id = requiredText(body, "id") ?: return err("invalid_payload", "id is required")
        val stored = activeItem(context, id)
        if (stored == null || stored.name != name) return ok(null)
        return ok(notificationJson(stored))
    }

    private fun getActive(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        if (!factoryRegistered(context, name)) {
            return err("missing_layout", "get_active needs create_custom_notification first")
        }
        val rows = JSONArray()
        for (id in stringList(ids(context, name))) {
            val stored = activeItem(context, id) ?: continue
            rows.put(notificationJson(stored))
        }
        return ok(rows)
    }

    private fun getProps(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val id = requiredText(body, "id") ?: return err("invalid_payload", "id is required")
        val stored = activeItem(context, id) ?: return err("not_found", "Notification '$id' is not active")
        return ok(stored.props)
    }

    private fun updateNotification(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val id = requiredText(body, "id") ?: return err("invalid_payload", "id is required")
        val previous = activeItem(context, id) ?: return err("not_found", "Notification '$id' is not active")
        val props = body.optJSONObject("props") ?: return propsError("props")
        val options = when (val field = objectField(body, "options")) {
            ObjectField.Invalid -> return err("invalid_payload", "options must be an object")
            ObjectField.Missing -> null
            is ObjectField.Value -> field.json
        }
        val denied = notificationGate(context)
        if (denied != null) return denied
        val stored = resolve(context, previous.name, id, props, options, previous)
            ?: return err("invalid_payload", "options must be an object")
        val failure = validate(context, stored)
        if (failure != null) return failure
        publish(context, stored)
        writeItem(context, stored)
        return ok(null)
    }

    private fun cancel(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val id = requiredText(body, "id") ?: return err("invalid_payload", "id is required")
        val manager = manager(context) ?: return ok(null)
        manager.cancel(id.hashCode())
        removeItem(context, id)
        return ok(null)
    }

    private fun cancelAll(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        if (!factoryRegistered(context, name)) {
            return err("missing_layout", "cancel_all needs create_custom_notification first")
        }
        val manager = manager(context)
        for (id in stringList(ids(context, name))) {
            manager?.cancel(id.hashCode())
            removeItem(context, id)
        }
        return ok(null)
    }

    private fun notificationGate(context: Context): String? {
        if (Build.VERSION.SDK_INT >= 33) {
            val granted = context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            if (!granted) return err("permission_denied", "POST_NOTIFICATIONS is required to post a notification")
        }
        val manager = manager(context) ?: return err("unavailable", "Notification manager is not available")
        if (!manager.areNotificationsEnabled()) return err("not_allowed", "Notifications are disabled")
        return null
    }

    private fun validate(context: Context, stored: Stored): String? {
        if (stored.color != null && !COLOR.matches(stored.color)) {
            return err("invalid_payload", "color must be #RRGGBB or #AARRGGBB")
        }
        if (stored.smallIcon != null) {
            val res = context.resources.getIdentifier(stored.smallIcon, "drawable", context.packageName)
            if (res == 0) return err("invalid_payload", "small_icon drawable '${stored.smallIcon}' does not exist")
        }
        val manager = manager(context) ?: return err("unavailable", "Notification manager is not available")
        if (Build.VERSION.SDK_INT >= 26 && stored.channelId != DEFAULT_CHANNEL && manager.getNotificationChannel(stored.channelId) == null) {
            return err("invalid_payload", "channel_id '${stored.channelId}' does not exist")
        }
        return null
    }

    private fun publish(context: Context, stored: Stored) {
        val manager = manager(context) ?: return
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(stored.channelId) == null && stored.channelId == DEFAULT_CHANNEL) {
            manager.createNotificationChannel(
                NotificationChannel(DEFAULT_CHANNEL, "Notifications", NotificationManager.IMPORTANCE_LOW),
            )
        }
        val icon = stored.smallIcon?.let { context.resources.getIdentifier(it, "drawable", context.packageName) }
            ?.takeIf { it != 0 }
            ?: android.R.drawable.ic_dialog_info
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            Notification.Builder(context, stored.channelId)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }
        builder.setSmallIcon(icon)
        if (stored.title != null) builder.setContentTitle(stored.title)
        if (stored.text != null) builder.setContentText(stored.text)
        if (stored.color != null) builder.setColor(Color.parseColor(stored.color))
        builder.setOngoing(stored.ongoing)
        builder.setAutoCancel(stored.autoCancel)
        if (stored.alertOnlyOnce) builder.setOnlyAlertOnce(true)
        if (stored.timeoutAfter != null) builder.setTimeoutAfter(stored.timeoutAfter)
        if (stored.url != null) {
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (launch != null) {
                launch.data = android.net.Uri.parse(stored.url)
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                builder.setContentIntent(PendingIntent.getActivity(context, stored.id.hashCode(), launch, flags))
            }
        }
        builder.extras.putString("geeknative.widgets.props", stored.props.toString())
        manager.notify(stored.id.hashCode(), builder.build())
    }

    private fun resolve(
        context: Context,
        name: String,
        id: String,
        props: JSONObject,
        options: JSONObject?,
        previous: Stored?,
    ): Stored? {
        if (options != null && options != JSONObject.NULL) {
            for (key in listOf("title", "text", "color", "channel_id", "small_icon", "url")) {
                if (options.has(key) && !options.isNull(key) && options.get(key) !is String) return null
            }
            for (key in listOf("alert_only_once", "auto_cancel", "ongoing")) {
                if (options.has(key) && !options.isNull(key) && options.get(key) !is Boolean) return null
            }
            if (options.has("timeout_after") && !options.isNull("timeout_after") && options.get("timeout_after") !is Number) return null
        }
        val ongoing = boolOption(options, "ongoing", previous?.ongoing ?: false)
        return Stored(
            id = id,
            name = name,
            props = props,
            title = stringOption(options, "title", previous?.title),
            text = stringOption(options, "text", previous?.text),
            color = stringOption(options, "color", previous?.color),
            channelId = stringOption(options, "channel_id", previous?.channelId) ?: DEFAULT_CHANNEL,
            smallIcon = stringOption(options, "small_icon", previous?.smallIcon),
            ongoing = ongoing,
            autoCancel = boolOption(options, "auto_cancel", previous?.autoCancel ?: !ongoing),
            alertOnlyOnce = boolOption(options, "alert_only_once", previous?.alertOnlyOnce ?: true),
            timeoutAfter = longOption(options, "timeout_after", previous?.timeoutAfter),
            url = stringOption(options, "url", previous?.url),
        )
    }

    private fun activeItem(context: Context, id: String): Stored? {
        val stored = readItem(context, id) ?: return null
        val manager = manager(context) ?: return stored
        val posted = manager.activeNotifications.any { it.id == id.hashCode() }
        if (!posted) {
            removeItem(context, id)
            return null
        }
        return stored
    }

    private fun readItem(context: Context, id: String): Stored? {
        val raw = prefs(context).getString(itemKey(id), null) ?: return null
        val json = JSONObject(raw)
        return Stored(
            id = json.getString("id"),
            name = json.getString("name"),
            props = json.getJSONObject("props"),
            title = json.optStringOrNull("title"),
            text = json.optStringOrNull("text"),
            color = json.optStringOrNull("color"),
            channelId = json.optString("channel_id", DEFAULT_CHANNEL),
            smallIcon = json.optStringOrNull("small_icon"),
            ongoing = json.optBoolean("ongoing", false),
            autoCancel = json.optBoolean("auto_cancel", true),
            alertOnlyOnce = json.optBoolean("alert_only_once", true),
            timeoutAfter = if (json.isNull("timeout_after")) null else json.optLong("timeout_after"),
            url = json.optStringOrNull("url"),
        )
    }

    private fun writeItem(context: Context, stored: Stored) {
        val ids = ids(context, stored.name)
        if (!ids.contains(stored.id)) ids.put(stored.id)
        prefs(context).edit()
            .putString(itemKey(stored.id), stored.toJson().toString())
            .putString(idsKey(stored.name), ids.toString())
            .commit()
    }

    private fun removeItem(context: Context, id: String) {
        val stored = readItem(context, id)
        val editor = prefs(context).edit().remove(itemKey(id))
        if (stored != null) {
            val ids = ids(context, stored.name)
            val next = JSONArray()
            for (index in 0 until ids.length()) {
                if (ids.getString(index) != id) next.put(ids.getString(index))
            }
            editor.putString(idsKey(stored.name), next.toString())
        }
        editor.commit()
    }

    private fun notificationJson(stored: Stored): JSONObject =
        JSONObject().put("id", stored.id).put("props", stored.props)

    private fun factories(context: Context): JSONArray {
        val raw = prefs(context).getString("notification.factories", null) ?: return JSONArray()
        return JSONArray(raw)
    }

    private fun factoryRegistered(context: Context, name: String): Boolean = factories(context).contains(name)

    private fun ids(context: Context, name: String): JSONArray {
        val raw = prefs(context).getString(idsKey(name), null) ?: return JSONArray()
        return JSONArray(raw)
    }

    private fun manager(context: Context): NotificationManager? =
        context.getSystemService(NotificationManager::class.java)

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun widget(name: String, field: String) = "widget.$name.$field"
    private fun itemKey(id: String) = "notification.item.$id"
    private fun idsKey(name: String) = "notification.ids.$name"

    private fun parse(raw: String): JSONObject? = try {
        JSONObject(raw)
    } catch (_: Exception) {
        null
    }

    private fun identifier(body: JSONObject, key: String): String? {
        if (!body.has(key) || body.isNull(key)) return null
        val value = body.get(key)
        if (value !is String || !IDENTIFIER.matches(value)) return null
        return value
    }

    private fun requiredText(body: JSONObject, key: String): String? {
        if (!body.has(key) || body.isNull(key)) return null
        val value = body.get(key)
        if (value !is String || value.isEmpty()) return null
        return value
    }

    private fun objectField(body: JSONObject, key: String): ObjectField {
        if (!body.has(key) || body.isNull(key)) return ObjectField.Missing
        return body.optJSONObject(key)?.let { ObjectField.Value(it) } ?: ObjectField.Invalid
    }

    private fun stringList(array: JSONArray): List<String> {
        val rows = ArrayList<String>(array.length())
        for (index in 0 until array.length()) rows.add(array.getString(index))
        return rows
    }

    private fun stringOption(options: JSONObject?, key: String, fallback: String?): String? {
        if (options == null || !options.has(key)) return fallback
        if (options.isNull(key)) return null
        return options.get(key) as? String
    }

    private fun boolOption(options: JSONObject?, key: String, fallback: Boolean): Boolean {
        if (options == null || !options.has(key) || options.isNull(key)) return fallback
        return options.get(key) as? Boolean ?: fallback
    }

    private fun longOption(options: JSONObject?, key: String, fallback: Long?): Long? {
        if (options == null || !options.has(key)) return fallback
        if (options.isNull(key)) return null
        val value = options.get(key)
        return (value as? Number)?.toLong()
    }

    private fun invalidObject() = err("invalid_payload", "payload is not a JSON object")
    private fun invalidName() = err("invalid_payload", "name must be a widget identifier")
    private fun propsError(field: String) = err("invalid_payload", "$field must be an object")

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

private sealed interface ObjectField {
    data object Missing : ObjectField
    data object Invalid : ObjectField
    data class Value(val json: JSONObject) : ObjectField
}

private data class Stored(
    val id: String,
    val name: String,
    val props: JSONObject,
    val title: String?,
    val text: String?,
    val color: String?,
    val channelId: String,
    val smallIcon: String?,
    val ongoing: Boolean,
    val autoCancel: Boolean,
    val alertOnlyOnce: Boolean,
    val timeoutAfter: Long?,
    val url: String?,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("name", name)
        .put("props", props)
        .put("title", title ?: JSONObject.NULL)
        .put("text", text ?: JSONObject.NULL)
        .put("color", color ?: JSONObject.NULL)
        .put("channel_id", channelId)
        .put("small_icon", smallIcon ?: JSONObject.NULL)
        .put("ongoing", ongoing)
        .put("auto_cancel", autoCancel)
        .put("alert_only_once", alertOnlyOnce)
        .put("timeout_after", timeoutAfter ?: JSONObject.NULL)
        .put("url", url ?: JSONObject.NULL)
}

private fun JSONArray.contains(value: String): Boolean {
    for (index in 0 until length()) if (getString(index) == value) return true
    return false
}

private fun JSONObject.optStringOrNull(key: String): String? {
    if (!has(key) || isNull(key)) return null
    return getString(key)
}
