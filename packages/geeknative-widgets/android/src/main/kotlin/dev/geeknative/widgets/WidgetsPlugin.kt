package dev.geeknative.widgets

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * Host plugin for `geeknative_widgets`. One `invoke` entry, same JSON envelope as a native module.
 * Supports Jetpack Glance App Widgets, snapshots, scheduled timelines, interactive widget actions,
 * placed-widget inspection, in-app widget pinning, and custom notifications on Android.
 */
object WidgetsPlugin {
    const val PREFS = WidgetsStore.PREFS
    private const val DEFAULT_CHANNEL = "expo_widgets_notifications"
    private val IDENTIFIER = Regex("^[A-Za-z_][A-Za-z0-9_]*$")
    private val COLOR = Regex("^#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$")

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return try {
            when (method) {
                "create_widget" -> createWidget(context, payloadJson)
                "reload" -> reload(context, payloadJson)
                "reload_all" -> reloadAll(context)
                "update_snapshot" -> updateSnapshot(context, payloadJson)
                "get_snapshot" -> getSnapshot(context, payloadJson)
                "update_timeline" -> updateTimeline(context, payloadJson)
                "get_timeline" -> getTimeline(context, payloadJson)
                "get_placed_widgets" -> getPlacedWidgets(context, payloadJson)
                "is_pin_widget_supported" -> isPinWidgetSupported(context)
                "request_pin_widget" -> requestPinWidget(context, payloadJson)
                "take_user_interactions" -> ok(WidgetsStore.takeInteractions(context))
                "set_configuration_parameter_enum" -> setConfigurationParameterEnum(context, payloadJson)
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
        WidgetsStore.registerWidget(context, name, props)
        return ok(null)
    }

    private suspend fun reload(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        GeeknativeWidgetRegistry.refreshWidget(context, name)
        return ok(null)
    }

    private suspend fun reloadAll(context: Context): String {
        GeeknativeWidgetRegistry.refreshAll(context)
        return ok(null)
    }

    private suspend fun updateSnapshot(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val props = body.optJSONObject("props") ?: return propsError("props")
        if (!WidgetsStore.isWidgetRegistered(context, name)) {
            return missingWidget()
        }
        WidgetsStore.storeSnapshot(context, name, props)
        GeeknativeWidgetRegistry.refreshWidget(context, name)
        return ok(null)
    }

    private fun getSnapshot(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        return ok(WidgetsStore.effectiveProps(context, name))
    }

    private suspend fun updateTimeline(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val entries = parseTimelineEntries(body)
            ?: return err("invalid_payload", "entries must be an array of { date, props }")
        if (!WidgetsStore.isWidgetRegistered(context, name)) {
            return missingWidget()
        }
        WidgetsStore.storeTimeline(context, name, entries)
        GeeknativeWidgetRegistry.refreshWidget(context, name)
        return ok(null)
    }

    private fun getTimeline(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        return ok(WidgetsStore.timeline(context, name))
    }

    private fun getPlacedWidgets(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val filterName: String? = if (!body.has("name") || body.isNull("name")) {
            null
        } else {
            identifier(body, "name") ?: return invalidName()
        }
        val manager = AppWidgetManager.getInstance(context)
        val rows = JSONArray()
        for ((widgetName, component) in GeeknativeWidgetRegistry.findAllWidgetComponents(context)) {
            if (filterName != null && widgetName != filterName) continue
            val ids = runCatching { manager.getAppWidgetIds(component) }.getOrDefault(IntArray(0))
            for (id in ids) {
                val options = runCatching { manager.getAppWidgetOptions(id) }.getOrNull()
                val minWidth = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) ?: 0
                val minHeight = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) ?: 0
                val family = GeeknativeWidgetEnvironment.classifyFamily(minWidth, minHeight)
                rows.put(
                    JSONObject()
                        .put("name", widgetName)
                        .put("family", family)
                        .put("widget_id", id),
                )
            }
        }
        return ok(rows)
    }

    private fun isPinWidgetSupported(context: Context): String {
        val supported = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported }.getOrDefault(false)
        } else {
            false
        }
        return ok(supported)
    }

    private fun requestPinWidget(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val component = GeeknativeWidgetRegistry.findWidgetComponent(context, name)
            ?: return err("missing_layout", "No AppWidgetProvider receiver registered in AndroidManifest.xml for widget '$name'")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return ok(false)
        }
        val manager = AppWidgetManager.getInstance(context)
        if (!manager.isRequestPinAppWidgetSupported) {
            return ok(false)
        }
        val accepted = manager.requestPinAppWidget(component, null, null)
        return ok(accepted)
    }

    private suspend fun setConfigurationParameterEnum(context: Context, raw: String): String {
        val body = parse(raw) ?: return invalidObject()
        val name = identifier(body, "name") ?: return invalidName()
        val parameter = requiredText(body, "parameter_name")
            ?: return err("invalid_payload", "parameter_name is required")
        val options: JSONArray? = if (!body.has("options") || body.isNull("options")) {
            null
        } else {
            parseConfigOptions(body) ?: return err("invalid_payload", "options must be an array of { name, value }")
        }
        WidgetsStore.setConfigurationOptions(context, name, parameter, options)
        GeeknativeWidgetRegistry.refreshWidget(context, name)
        return ok(null)
    }

    private fun widgetsDirectory(context: Context): String {
        val dir = File(context.filesDir, "widgets")
        if (!dir.isDirectory && !dir.mkdirs()) return err("unavailable", "Could not create the widgets directory")
        return ok(dir.toURI().toString())
    }

    internal fun handleNotificationInteraction(
        context: Context,
        factoryName: String,
        notificationId: String,
        target: String,
        nextProps: JSONObject?,
        patchProps: JSONObject?,
    ) {
        val stored = readItem(context, notificationId) ?: return
        if (stored.name != factoryName) return
        val updatedProps = WidgetsStore.applyInteraction(
            context = context,
            source = factoryName,
            target = target,
            nextProps = nextProps,
            patchProps = patchProps,
            basePropsOverride = stored.props,
            notificationId = notificationId,
        )
        val updatedStored = stored.copy(props = updatedProps)
        publish(context, updatedStored)
        writeItem(context, updatedStored)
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

        val customViews = GeeknativeCustomNotifications.buildViews(context, stored.name, stored.id, stored.props)
        if (customViews != null) {
            builder.setCustomContentView(customViews.first)
            if (customViews.second != null) {
                builder.setCustomBigContentView(customViews.second)
            }
            builder.setStyle(Notification.DecoratedCustomViewStyle())
        }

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
        @Suppress("UNUSED_PARAMETER") context: Context,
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

    private fun parseTimelineEntries(body: JSONObject): List<Pair<Long, JSONObject>>? {
        if (!body.has("entries") || body.isNull("entries")) return null
        val rows = body.optJSONArray("entries") ?: return null
        val parsed = ArrayList<Pair<Long, JSONObject>>(rows.length())
        for (index in 0 until rows.length()) {
            val entry = rows.optJSONObject(index) ?: return null
            if (!entry.has("date") || entry.isNull("date")) return null
            val rawDate = entry.get("date")
            if (rawDate !is Number) return null
            val props = entry.optJSONObject("props") ?: return null
            parsed.add(rawDate.toLong() to props)
        }
        return parsed
    }

    private fun parseConfigOptions(body: JSONObject): JSONArray? {
        val rows = body.optJSONArray("options") ?: return null
        val clean = JSONArray()
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: return null
            val name = row.opt("name") as? String ?: return null
            val choice = row.opt("value") as? String ?: return null
            val item = JSONObject().put("name", name).put("value", choice)
            if (row.has("subtitle") && !row.isNull("subtitle")) {
                val subtitle = row.opt("subtitle") as? String ?: return null
                item.put("subtitle", subtitle)
            }
            clean.put(item)
        }
        return clean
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
    private fun missingWidget() = err("missing_layout", "update needs create_widget first")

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
