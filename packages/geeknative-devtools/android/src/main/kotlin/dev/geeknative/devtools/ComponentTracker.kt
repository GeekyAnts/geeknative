package dev.geeknative.devtools

import org.json.JSONArray
import org.json.JSONObject

/** In-memory UI execution collector. Recording does not write Compose state. */
object ComponentTracker {
    data class UpdateEvent(
        val component: String,
        val instanceId: String,
        val platform: String,
        val durationMs: Double,
        val reason: String,
        val timestamp: Long,
    )

    private data class Bucket(
        var updates: Long = 0,
        var totalDurationMs: Double = 0.0,
        var lastDurationMs: Double = 0.0,
        var maxDurationMs: Double = 0.0,
        var lastUpdated: Long = 0,
        var normal: Long = 0,
        var hotReload: Long = 0,
        var unknown: Long = 0,
    )

    private val lock = Any()
    private var paused = false
    private var enabled = BuildConfig.DEBUG
    private val components = linkedMapOf<String, Bucket>()
    private val instances = linkedMapOf<String, LinkedHashMap<String, Bucket>>()
    private val history = mutableListOf<UpdateEvent>()
    private const val historyLimit = 50
    private val reasons = setOf("initial", "state_update", "parent_update", "hot_reload", "unknown")

    fun isEnabled(): Boolean = synchronized(lock) { enabled }

    fun setEnabled(next: Boolean) = synchronized(lock) {
        enabled = next
    }

    fun pause() = synchronized(lock) {
        paused = true
    }

    fun resume() = synchronized(lock) {
        paused = false
    }

    fun reset() = synchronized(lock) {
        paused = false
        components.clear()
        instances.clear()
        history.clear()
    }

    fun record(
        component: String,
        instanceId: String? = null,
        durationMs: Double = 0.0,
        reason: String = "unknown",
        timestamp: Long = System.currentTimeMillis(),
        platform: String = "android",
    ) {
        val name = component.trim()
        if (name.isEmpty()) return
        val instance = instanceId?.trim().orEmpty().ifEmpty { name }
        val resolvedReason = if (reason in reasons) reason else "unknown"
        val event = UpdateEvent(
            component = name,
            instanceId = instance,
            platform = platform,
            durationMs = if (durationMs.isFinite()) durationMs else 0.0,
            reason = resolvedReason,
            timestamp = timestamp,
        )
        synchronized(lock) {
            if (!enabled || paused) return
            add(components.getOrPut(name) { Bucket() }, event)
            val byInstance = instances.getOrPut(name) { linkedMapOf() }
            add(byInstance.getOrPut(instance) { Bucket() }, event)
            history += event
            if (history.size > historyLimit) {
                history.subList(0, history.size - historyLimit).clear()
            }
        }
    }

    fun snapshot(): JSONObject = synchronized(lock) {
        val rows = JSONArray()
        var total = 0L
        components.keys.sorted().forEach { name ->
            val bucket = components.getValue(name)
            total += bucket.updates
            val instanceRows = JSONArray()
            instances[name]?.keys?.sorted()?.forEach { instanceId ->
                instanceRows.put(metricsRow(name, instanceId, instances.getValue(name).getValue(instanceId)))
            }
            rows.put(metricsRow(name, null, bucket).put("instances", instanceRows))
        }
        val historyRows = JSONArray()
        history.forEach { event ->
            historyRows.put(
                JSONObject()
                    .put("component", event.component)
                    .put("instanceId", event.instanceId)
                    .put("platform", event.platform)
                    .put("durationMs", event.durationMs)
                    .put("reason", event.reason)
                    .put("timestamp", event.timestamp),
            )
        }
        JSONObject()
            .put("paused", paused)
            .put("totalUpdates", total)
            .put("components", rows)
            .put("history", historyRows)
    }

    private fun add(bucket: Bucket, event: UpdateEvent) {
        bucket.updates += 1
        bucket.totalDurationMs += event.durationMs
        bucket.lastDurationMs = event.durationMs
        bucket.maxDurationMs = maxOf(bucket.maxDurationMs, event.durationMs)
        bucket.lastUpdated = event.timestamp
        when (event.reason) {
            "hot_reload" -> bucket.hotReload += 1
            "unknown" -> bucket.unknown += 1
            else -> bucket.normal += 1
        }
    }

    private fun metricsRow(component: String, instanceId: String?, bucket: Bucket): JSONObject {
        val row = JSONObject()
            .put("component", component)
            .put("updates", bucket.updates)
            .put("lastDurationMs", bucket.lastDurationMs)
            .put("averageDurationMs", if (bucket.updates == 0L) 0.0 else bucket.totalDurationMs / bucket.updates)
            .put("maxDurationMs", bucket.maxDurationMs)
            .put("lastUpdated", bucket.lastUpdated)
            .put("normal", bucket.normal)
            .put("hotReload", bucket.hotReload)
            .put("unknown", bucket.unknown)
        if (instanceId != null) row.put("instanceId", instanceId)
        return row
    }
}
