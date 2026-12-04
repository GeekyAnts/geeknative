package com.geeknative.location

import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject

/**
 * One pass around the location engine: input, actions, native work, events, public result.
 * The Rust mutex is released before any platform call or listener runs.
 */
internal interface DeviceReport {
    fun permission(): JSONObject
    fun provider(): String

    companion object {
        val EMPTY: DeviceReport = object : DeviceReport {
            override fun permission() = JSONObject()
            override fun provider() = ""
        }
    }
}

internal class LocationEngineClient(
    private val bridge: LocationBridge,
    private val source: LocationSource,
    private val permissions: PermissionGateway,
    private val device: DeviceReport = DeviceReport.EMPTY,
) : LocationSink {
    private val lock = Any()
    private var depth = 0
    private var disposed = false
    private val deliveries = ArrayDeque<() -> Unit>()
    private val waiters = LinkedHashMap<String, Waiter>()
    private var watchSession: String? = null
    private var watchListener: ((LocationResult) -> Unit)? = null
    private var leftover: LocationException? = null

    fun initialize() {
        cycle(input("initialize"))
    }

    suspend fun requestPermission(): LocationPermission = suspendCancellableCoroutine { continuation ->
        ensureActive()
        val requestId = newId()
        waiters[requestId] = Waiter.Permission(
            resume = { permission -> if (continuation.isActive) continuation.resume(permission) },
            fail = { error -> if (continuation.isActive) continuation.resumeWithException(error) },
        )
        continuation.invokeOnCancellation { cycle(input("cancel_request") { put("requestId", requestId) }) }
        cycle(stated("request_permission") { put("requestId", requestId) })
    }

    fun publishPermission(permission: LocationPermission) {
        cycle(input("permission_changed") {
            put("status", if (permission.granted) "granted" else "denied")
            put("canAskAgain", permission.canAskAgain)
            put("precise", permission.accuracy == LocationPermissionAccuracy.PRECISE)
        })
    }

    suspend fun getCurrent(options: LocationOptions): GeoLocation = suspendCancellableCoroutine { continuation ->
        ensureActive()
        validate(options)
        val requestId = newId()
        waiters[requestId] = Waiter.Current(
            resume = { location -> if (continuation.isActive) continuation.resume(location) },
            fail = { error -> if (continuation.isActive) continuation.resumeWithException(error) },
        )
        continuation.invokeOnCancellation { cycle(input("cancel_request") { put("requestId", requestId) }) }
        cycle(stated("get_current_location") {
            put("requestId", requestId)
            put("options", optionsJson(options))
        })
    }

    suspend fun getLastKnown(): GeoLocation? = suspendCancellableCoroutine { continuation ->
        ensureActive()
        val requestId = newId()
        waiters[requestId] = Waiter.LastKnown(
            resume = { location -> if (continuation.isActive) continuation.resume(location) },
            fail = { error -> if (continuation.isActive) continuation.resumeWithException(error) },
        )
        continuation.invokeOnCancellation { cycle(input("cancel_request") { put("requestId", requestId) }) }
        cycle(stated("get_last_known") { put("requestId", requestId) })
    }

    fun watch(options: LocationOptions, listener: (LocationResult) -> Unit): LocationSubscription {
        ensureActive()
        validate(options)
        if (watchListener != null) {
            throw LocationException(LocationErrorCode.INVALID_CONFIGURATION, "a tracking subscription is already active")
        }
        val sessionId = newId()
        watchSession = sessionId
        watchListener = listener
        cycle(stated("start_tracking") {
            put("sessionId", sessionId)
            put("options", optionsJson(options))
        })
        return LocationSubscription {
            if (watchSession == sessionId) {
                watchSession = null
                watchListener = null
            }
            cycle(input("stop_tracking") { put("sessionId", sessionId) })
        }
    }

    fun updateConfig(options: LocationOptions) {
        ensureActive()
        validate(options)
        leftover = null
        cycle(input("update_config") { put("options", optionsJson(options)) })
        leftover?.let { throw it }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        val error = LocationException(LocationErrorCode.SDK_DISPOSED, "SDK disposed")
        val pending = waiters.values.toList()
        waiters.clear()
        watchListener = null
        watchSession = null
        pending.forEach { waiter ->
            // Resuming a coroutine here can surface the same error on this stack. dispose() itself must not throw.
            runCatching { waiter.reject(error) }
        }
        cycle(input("reset"))
        source.close()
        bridge.close()
    }

    override fun onPermission(requestId: String, status: String, canAskAgain: Boolean, precise: Boolean) {
        cycle(input("permission_changed") {
            put("requestId", requestId)
            put("status", status)
            put("canAskAgain", canAskAgain)
            put("precise", precise)
        })
    }

    override fun onProviderStatus(status: String) {
        cycle(input("provider_status_changed") { put("status", status) })
    }

    override fun onCurrent(requestId: String, generation: Long, location: GeoLocation?, code: String?, message: String?) {
        cycle(input("current_location_result") {
            put("requestId", requestId)
            put("generation", generation)
            if (location != null) put("location", locationJson(location))
            if (code != null) put("code", code)
            if (message != null) put("message", message)
        })
    }

    override fun onUpdate(sessionId: String, generation: Long, location: GeoLocation) {
        cycle(input("location_received") {
            put("sessionId", sessionId)
            put("generation", generation)
            put("location", locationJson(location))
        })
    }

    override fun onFailed(requestId: String?, sessionId: String?, generation: Long, code: String, message: String) {
        cycle(input("location_failed") {
            if (requestId != null) put("requestId", requestId)
            if (sessionId != null) put("sessionId", sessionId)
            put("generation", generation)
            put("code", code)
            put("message", message)
        })
    }

    override fun onForeground(foreground: Boolean) {
        cycle(input(if (foreground) "foreground" else "background"))
    }

    private fun cycle(json: String) {
        if (depth >= MAX_DEPTH) return
        depth += 1
        try {
            val actions: JSONArray
            val events: JSONArray
            synchronized(lock) {
                actions = JSONArray(bridge.handle(json))
                events = JSONArray(bridge.takeEvents())
            }
            enqueue(events)
            execute(actions)
        } finally {
            depth -= 1
            if (depth == 0) flush()
        }
    }

    /** LocationActionExecutor: native work only. Emit actions are delivered from the event queue. */
    private fun execute(actions: JSONArray) {
        val seen = HashSet<String>()
        for (index in 0 until actions.length()) {
            val action = actions.getJSONObject(index)
            val op = action.optString("op")
            val key = "$op|${action.optString("requestId")}|${action.optString("sessionId")}|${action.optLong("generation")}"
            if (!seen.add(key)) continue
            when (op) {
                "requestPermission" -> permissions.request(action.text("requestId"), action.optBoolean("precise", true))
                "getCurrentLocation" -> source.getCurrent(
                    action.text("requestId"),
                    action.long("generation"),
                    action.text("accuracy").ifEmpty { "balanced" },
                    action.long("timeoutMs"),
                    action.long("maximumAgeMs"),
                )
                "getLastKnownLocation" -> source.getLastKnown(action.text("requestId"), action.long("generation"))
                "startLocationUpdates" -> source.startUpdates(
                    action.text("sessionId"),
                    action.long("generation"),
                    action.text("accuracy").ifEmpty { "balanced" },
                    action.number("distanceInterval"),
                    action.long("timeIntervalMs"),
                )
                "stopLocationUpdates" -> source.stopUpdates(action.text("sessionId"), action.long("generation"))
                "updateLocationConfig" -> source.updateConfig(
                    action.text("sessionId"),
                    action.long("generation"),
                    action.text("accuracy").ifEmpty { "balanced" },
                    action.number("distanceInterval"),
                    action.long("timeIntervalMs"),
                )
            }
        }
    }

    /** LocationEventDispatcher: one delivery per queued Rust event. */
    private fun enqueue(events: JSONArray) {
        for (index in 0 until events.length()) {
            val event = events.getJSONObject(index)
            when (event.optString("kind")) {
                "permission" -> deliverPermission(event)
                "location" -> deliverLocation(event)
                "error" -> deliverError(event)
            }
        }
    }

    private fun deliverPermission(event: JSONObject) {
        val requestId = event.optString("requestId")
        val waiter = waiters[requestId] as? Waiter.Permission ?: return
        waiters.remove(requestId)
        val status = event.optString("status")
        deliveries += {
            when (status) {
                "restricted" -> waiter.fail(locationError("permission_restricted", "location permission is restricted", null))
                "granted" -> waiter.resume(
                    LocationPermission(
                        granted = true,
                        accuracy = if (event.optBoolean("precise")) LocationPermissionAccuracy.PRECISE else LocationPermissionAccuracy.APPROXIMATE,
                        canAskAgain = true,
                    ),
                )
                else -> waiter.resume(
                    LocationPermission(
                        granted = false,
                        accuracy = LocationPermissionAccuracy.NONE,
                        canAskAgain = event.optBoolean("canAskAgain", true),
                    ),
                )
            }
        }
    }

    private fun deliverLocation(event: JSONObject) {
        val requestId = event.optString("requestId")
        val location = event.optJSONObject("location")?.let(::readLocation) ?: return
        if (requestId.isNotEmpty()) {
            when (val waiter = waiters.remove(requestId)) {
                is Waiter.Current -> deliveries += { waiter.resume(location) }
                is Waiter.LastKnown -> deliveries += { waiter.resume(location) }
                else -> Unit
            }
            return
        }
        val listener = watchListener ?: return
        deliveries += { listener(LocationResult.Success(location)) }
    }

    private fun deliverError(event: JSONObject) {
        val error = locationError(event.optString("code"), event.optString("message", "location failed"), event.optString("detail").ifEmpty { null })
        val requestId = event.optString("requestId")
        if (requestId.isNotEmpty()) {
            when (val waiter = waiters.remove(requestId)) {
                is Waiter.LastKnown if error.code == LocationErrorCode.LOCATION_UNAVAILABLE -> deliveries += { waiter.resume(null) }
                null -> Unit
                else -> deliveries += { waiter.reject(error) }
            }
            return
        }
        val listener = watchListener
        if (listener != null) {
            if (isTerminal(error.code)) {
                watchListener = null
                watchSession = null
            }
            deliveries += { listener(LocationResult.Error(error)) }
            return
        }
        leftover = error
    }

    private fun flush() {
        while (deliveries.isNotEmpty()) deliveries.removeFirst().invoke()
    }

    private fun ensureActive() {
        if (disposed) throw LocationException(LocationErrorCode.SDK_DISPOSED, "SDK disposed")
    }

    private fun validate(options: LocationOptions) {
        if (!options.distanceInterval.isFinite() || options.distanceInterval < 0.0 || options.timeIntervalMs < 0 || options.timeoutMs < 0) {
            throw LocationException(LocationErrorCode.INVALID_CONFIGURATION, "location options are invalid")
        }
    }

    private fun stated(kind: String, fill: JSONObject.() -> Unit = {}): String =
        input(kind) {
            val permission = device.permission()
            if (permission.length() > 0) put("permission", permission)
            val provider = device.provider()
            if (provider.isNotEmpty()) put("provider", provider)
            fill()
        }

    private fun input(kind: String, fill: JSONObject.() -> Unit = {}): String =
        JSONObject().apply {
            put("protocol", 1)
            put("kind", kind)
            fill()
        }.toString()

    private fun optionsJson(options: LocationOptions) = JSONObject()
        .put("accuracy", options.accuracy.wire())
        .put("distanceInterval", options.distanceInterval)
        .put("timeIntervalMs", options.timeIntervalMs)
        .put("timeoutMs", options.timeoutMs)
        .put("maximumAgeMs", options.maximumAgeMs)

    private fun locationJson(location: GeoLocation): JSONObject {
        val json = JSONObject()
            .put("latitude", location.latitude)
            .put("longitude", location.longitude)
            .put("accuracy", location.accuracy)
            .put("timestamp", location.timestamp)
        location.altitude?.let { json.put("altitude", it) }
        location.altitudeAccuracy?.let { json.put("altitudeAccuracy", it) }
        location.speed?.let { json.put("speed", it) }
        location.heading?.let { json.put("heading", it) }
        location.source?.let { json.put("source", it) }
        return json
    }

    private fun readLocation(json: JSONObject) = GeoLocation(
        latitude = json.getDouble("latitude"),
        longitude = json.getDouble("longitude"),
        accuracy = json.getDouble("accuracy"),
        altitude = json.optionalDouble("altitude"),
        altitudeAccuracy = json.optionalDouble("altitudeAccuracy"),
        speed = json.optionalDouble("speed"),
        heading = json.optionalDouble("heading"),
        timestamp = json.getLong("timestamp"),
        source = json.optString("source").ifEmpty { null },
    )

    private fun newId(): String = UUID.randomUUID().toString()

    private sealed class Waiter {
        class Permission(val resume: (LocationPermission) -> Unit, val fail: (LocationException) -> Unit) : Waiter()
        class Current(val resume: (GeoLocation) -> Unit, val fail: (LocationException) -> Unit) : Waiter()
        class LastKnown(val resume: (GeoLocation?) -> Unit, val fail: (LocationException) -> Unit) : Waiter()
    }

    private fun Waiter.reject(error: LocationException) {
        when (this) {
            is Waiter.Permission -> fail(error)
            is Waiter.Current -> fail(error)
            is Waiter.LastKnown -> fail(error)
        }
    }

    private companion object {
        const val MAX_DEPTH = 8
    }
}

internal interface PermissionGateway {
    fun request(requestId: String, precise: Boolean)
}

private fun JSONObject.optionalDouble(key: String): Double? =
    if (!has(key) || isNull(key)) null else getDouble(key)

/** Reads a camelCase field, then the snake_case name older engine builds emitted. */
private fun JSONObject.text(camel: String): String {
    val key = field(camel) ?: return ""
    return if (isNull(key)) "" else getString(key)
}

private fun JSONObject.long(camel: String): Long {
    val key = field(camel) ?: return 0L
    return if (isNull(key)) 0L else getLong(key)
}

private fun JSONObject.number(camel: String): Double {
    val key = field(camel) ?: return 0.0
    return if (isNull(key)) 0.0 else getDouble(key)
}

private fun JSONObject.field(camel: String): String? {
    if (has(camel)) return camel
    val snake = camel.replace(Regex("([A-Z])")) { "_${it.value.lowercase()}" }
    return if (has(snake)) snake else null
}
