package dev.geeknative.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

/**
 * Thread-safe persistent store for Android App Widgets, scheduled timelines,
 * dynamic configuration options, and interactive widget/notification events.
 */
object WidgetsStore {
    const val PREFS = "dev.geeknative.widgets"
    internal const val ACTION_TIMELINE_TICK = "dev.geeknative.widgets.TIMELINE_TICK"
    internal const val EXTRA_WIDGET_NAME = "dev.geeknative.widgets.EXTRA_WIDGET_NAME"
    private const val MAX_QUEUED_INTERACTIONS = 100

    private val lock = Any()

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun widgetKey(name: String, field: String) = "widget.$name.$field"

    fun registerWidget(context: Context, name: String, initialProps: JSONObject?) {
        synchronized(lock) {
            val editor = prefs(context).edit().putBoolean(widgetKey(name, "registered"), true)
            if (initialProps == null) {
                editor.remove(widgetKey(name, "initial_props"))
            } else {
                editor.putString(widgetKey(name, "initial_props"), initialProps.toString())
            }
            editor.commit()
        }
    }

    fun isWidgetRegistered(context: Context, name: String): Boolean = synchronized(lock) {
        prefs(context).getBoolean(widgetKey(name, "registered"), false)
    }

    fun storeSnapshot(
        context: Context,
        name: String,
        props: JSONObject,
        nowMillis: Long = System.currentTimeMillis(),
    ): Boolean {
        val singleTimeline = JSONArray().put(
            JSONObject()
                .put("date", nowMillis)
                .put("props", JSONObject(props.toString())),
        )
        synchronized(lock) {
            prefs(context).edit()
                .putString(widgetKey(name, "snapshot"), props.toString())
                .putString(widgetKey(name, "timeline"), singleTimeline.toString())
                .commit()
        }
        cancelTimelineAlarm(context, name)
        return true
    }

    fun storeTimeline(
        context: Context,
        name: String,
        entries: List<Pair<Long, JSONObject>>,
        nowMillis: Long = System.currentTimeMillis(),
    ): Boolean {
        val sorted = entries.sortedBy { it.first }
        val array = JSONArray()
        for ((date, props) in sorted) {
            array.put(
                JSONObject()
                    .put("date", date)
                    .put("props", JSONObject(props.toString())),
            )
        }
        val active = resolveActiveFromSorted(sorted, nowMillis)
        synchronized(lock) {
            val editor = prefs(context).edit()
                .putString(widgetKey(name, "timeline"), array.toString())
            if (active != null) {
                editor.putString(widgetKey(name, "snapshot"), active.toString())
            }
            editor.commit()
        }
        scheduleNextTimelineTick(context, name, nowMillis)
        return true
    }

    fun timeline(context: Context, name: String): JSONArray {
        val raw = synchronized(lock) {
            prefs(context).getString(widgetKey(name, "timeline"), null)
        } ?: return JSONArray()
        return runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
    }

    /**
     * Resolves the active widget props JSON object at [nowMillis] (`timeline` -> `snapshot` -> `initial_props`).
     */
    fun effectiveProps(
        context: Context,
        name: String,
        nowMillis: Long = System.currentTimeMillis(),
    ): JSONObject? {
        val (timelineRaw, snapshotRaw, initialRaw) = synchronized(lock) {
            val p = prefs(context)
            Triple(
                p.getString(widgetKey(name, "timeline"), null),
                p.getString(widgetKey(name, "snapshot"), null),
                p.getString(widgetKey(name, "initial_props"), null),
            )
        }

        if (timelineRaw != null) {
            val parsed = parseTimelinePairs(timelineRaw)
            val fromTimeline = resolveActiveFromSorted(parsed, nowMillis)
            if (fromTimeline != null) return fromTimeline
        }
        if (snapshotRaw != null) {
            runCatching { JSONObject(snapshotRaw) }.getOrNull()?.let { return it }
        }
        if (initialRaw != null) {
            runCatching { JSONObject(initialRaw) }.getOrNull()?.let { return it }
        }
        return null
    }

    fun nextTimelineTransitionMillis(
        context: Context,
        name: String,
        nowMillis: Long = System.currentTimeMillis(),
    ): Long? {
        val raw = synchronized(lock) {
            prefs(context).getString(widgetKey(name, "timeline"), null)
        } ?: return null
        val pairs = parseTimelinePairs(raw)
        return pairs.firstOrNull { it.first > nowMillis }?.first
    }

    fun scheduleNextTimelineTick(
        context: Context,
        name: String,
        nowMillis: Long = System.currentTimeMillis(),
    ) {
        val nextAt = nextTimelineTransitionMillis(context, name, nowMillis)
        if (nextAt == null) {
            cancelTimelineAlarm(context, name)
            return
        }
        val alarmManager = context.applicationContext.getSystemService(AlarmManager::class.java) ?: return
        val pending = timelinePendingIntent(context, name, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            ?: return
        val windowLengthMs = 10_000L
        runCatching {
            alarmManager.setWindow(AlarmManager.RTC_WAKEUP, nextAt, windowLengthMs, pending)
        }
    }

    fun cancelTimelineAlarm(context: Context, name: String) {
        val alarmManager = context.applicationContext.getSystemService(AlarmManager::class.java) ?: return
        val pending = timelinePendingIntent(context, name, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
        if (pending != null) {
            runCatching { alarmManager.cancel(pending) }
            pending.cancel()
        }
    }

    fun setConfigurationOptions(context: Context, name: String, parameter: String, options: JSONArray?) {
        val key = widgetKey(name, "configuration.$parameter")
        synchronized(lock) {
            val editor = prefs(context).edit()
            if (options == null) editor.remove(key)
            else editor.putString(key, options.toString())
            editor.commit()
        }
    }

    fun configurationOptions(context: Context, name: String, parameter: String): JSONArray {
        val raw = synchronized(lock) {
            prefs(context).getString(widgetKey(name, "configuration.$parameter"), null)
        } ?: return JSONArray()
        return runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
    }

    /**
     * Applies an interactive widget or custom notification action, updates stored props,
     * and queues a `UserInteractionEvent` for `take_user_interactions()`.
     */
    fun applyInteraction(
        context: Context,
        source: String,
        target: String,
        nextProps: JSONObject? = null,
        patchProps: JSONObject? = null,
        basePropsOverride: JSONObject? = null,
        notificationId: String? = null,
        nowMillis: Long = System.currentTimeMillis(),
    ): JSONObject {
        val current = basePropsOverride
            ?: effectiveProps(context, source, nowMillis)
            ?: JSONObject()
        val updated = when {
            nextProps != null -> JSONObject(nextProps.toString())
            patchProps != null -> applyPatch(current, patchProps)
            else -> JSONObject(current.toString())
        }

        if (notificationId == null) {
            storeSnapshot(context, source, updated, nowMillis)
        }

        val event = JSONObject()
            .put("source", source)
            .put("target", target)
            .put("timestamp", nowMillis)
            .put("props", JSONObject(updated.toString()))
        if (notificationId != null) {
            event.put("notification_id", notificationId)
        }

        synchronized(lock) {
            val p = prefs(context)
            val existing = p.getString("widget.interactions", null)
                ?.let { runCatching { JSONArray(it) }.getOrNull() }
                ?: JSONArray()
            existing.put(event)
            val trimmed = if (existing.length() > MAX_QUEUED_INTERACTIONS) {
                val next = JSONArray()
                for (i in (existing.length() - MAX_QUEUED_INTERACTIONS) until existing.length()) {
                    next.put(existing.get(i))
                }
                next
            } else {
                existing
            }
            p.edit().putString("widget.interactions", trimmed.toString()).commit()
        }

        return updated
    }

    fun takeInteractions(context: Context): JSONArray = synchronized(lock) {
        val p = prefs(context)
        val raw = p.getString("widget.interactions", null) ?: return JSONArray()
        p.edit().remove("widget.interactions").commit()
        runCatching { JSONArray(raw) }.getOrElse { JSONArray() }
    }

    private fun applyPatch(base: JSONObject, patch: JSONObject): JSONObject {
        val result = JSONObject(base.toString())
        val keys = patch.keys()
        while (keys.hasNext()) {
            when (val key = keys.next()) {
                "\$inc" -> {
                    val deltas = patch.optJSONObject(key) ?: continue
                    val deltaKeys = deltas.keys()
                    while (deltaKeys.hasNext()) {
                        val field = deltaKeys.next()
                        val delta = deltas.opt(field) as? Number ?: continue
                        val prev = (result.opt(field) as? Number)?.toDouble() ?: 0.0
                        val sum = prev + delta.toDouble()
                        if (sum % 1.0 == 0.0) {
                            result.put(field, sum.toLong())
                        } else {
                            result.put(field, sum)
                        }
                    }
                }
                "\$toggle" -> {
                    val fields = patch.optJSONArray(key) ?: continue
                    for (i in 0 until fields.length()) {
                        val field = fields.optString(i)
                        if (field.isNotEmpty()) {
                            result.put(field, !result.optBoolean(field, false))
                        }
                    }
                }
                else -> {
                    result.put(key, patch.get(key))
                }
            }
        }
        return result
    }

    private fun parseTimelinePairs(raw: String): List<Pair<Long, JSONObject>> {
        val array = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        val pairs = ArrayList<Pair<Long, JSONObject>>(array.length())
        for (index in 0 until array.length()) {
            val row = array.optJSONObject(index) ?: continue
            if (!row.has("date")) continue
            val date = (row.opt("date") as? Number)?.toLong() ?: continue
            val props = row.optJSONObject("props") ?: continue
            pairs.add(date to props)
        }
        return pairs.sortedBy { it.first }
    }

    private fun resolveActiveFromSorted(
        sorted: List<Pair<Long, JSONObject>>,
        nowMillis: Long,
    ): JSONObject? {
        if (sorted.isEmpty()) return null
        var bestPast: JSONObject? = null
        for ((date, props) in sorted) {
            if (date <= nowMillis) {
                bestPast = props
            } else {
                break
            }
        }
        val chosen = bestPast ?: sorted.first().second
        return JSONObject(chosen.toString())
    }

    private fun timelinePendingIntent(context: Context, name: String, flags: Int): PendingIntent? {
        val intent = Intent(context.applicationContext, GeeknativeWidgetTimelineReceiver::class.java).apply {
            action = ACTION_TIMELINE_TICK
            putExtra(EXTRA_WIDGET_NAME, name)
        }
        return PendingIntent.getBroadcast(context.applicationContext, ("timeline:$name").hashCode(), intent, flags)
    }
}
