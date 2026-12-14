package dev.geeknative.sensors

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.SystemClock
import android.view.Surface
import android.view.WindowManager
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Host plugin for `geeknative_sensors`. One `invoke` entry, same JSON envelope as a native module.
 */
object SensorsPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return Host.invoke(context, method, payloadJson)
    }
}

private const val BUFFER_LIMIT = 256

private val deviceSensors = listOf(
    "magnetometer_uncalibrated",
    "light_sensor",
    "device_motion",
    "accelerometer",
    "gyroscope",
    "magnetometer",
    "barometer",
)
private val deviceOps = setOf(
    "is_available",
    "get_permissions",
    "request_permissions",
    "set_update_interval",
    "add_listener",
    "remove_subscription",
    "remove_all_listeners",
    "has_listeners",
    "get_listener_count",
    "take_updates",
)
private val pedometerOps = setOf(
    "is_available",
    "get_permissions",
    "request_permissions",
    "get_step_count",
    "watch_step_count",
    "remove_subscription",
    "take_updates",
)
private val motionSensorTypes = intArrayOf(
    Sensor.TYPE_GYROSCOPE,
    Sensor.TYPE_ACCELEROMETER,
    Sensor.TYPE_LINEAR_ACCELERATION,
    Sensor.TYPE_ROTATION_VECTOR,
    Sensor.TYPE_GRAVITY,
)

private object Host {
    private val gate = Any()
    private val sessions = mutableMapOf<String, Session>()
    private var appContext: Context? = null
    private var stepBaseline: Float? = null
    private var linear: Axes? = null
    private var accel: Axes? = null
    private var gravityAxes: Axes? = null
    private var gyro: Axes? = null
    private var rotation: JSONObject? = null
    private var lastMotionAt = 0L
    private var motionIntervalMs = 100.0

    private val accelerometerListener = AxisListener("accelerometer") { event ->
        if (event.values.size < 3) return@AxisListener null
        val earth = SensorManager.GRAVITY_EARTH.toDouble()
        vector(event.values[0] / earth, event.values[1] / earth, event.values[2] / earth, seconds(event))
    }
    private val gyroscopeListener = AxisListener("gyroscope") { event ->
        if (event.values.size < 3) return@AxisListener null
        vector(event.values[0].toDouble(), event.values[1].toDouble(), event.values[2].toDouble(), seconds(event))
    }
    private val magnetometerListener = AxisListener("magnetometer") { event ->
        if (event.values.size < 3) return@AxisListener null
        vector(event.values[0].toDouble(), event.values[1].toDouble(), event.values[2].toDouble(), seconds(event))
    }
    private val uncalibratedListener = AxisListener("magnetometer_uncalibrated") { event ->
        if (event.values.size < 3) return@AxisListener null
        vector(event.values[0].toDouble(), event.values[1].toDouble(), event.values[2].toDouble(), seconds(event))
    }
    private val barometerListener = AxisListener("barometer") { event ->
        if (event.values.isEmpty()) return@AxisListener null
        JSONObject().put("pressure", event.values[0].toDouble()).put("timestamp", seconds(event))
    }
    private val lightListener = AxisListener("light_sensor") { event ->
        if (event.values.isEmpty()) return@AxisListener null
        JSONObject().put("illuminance", event.values[0].toDouble()).put("timestamp", seconds(event))
    }
    private val pedometerListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            if (event.values.isEmpty()) return
            val value = event.values[0]
            if (stepBaseline == null) stepBaseline = value - 1f
            val steps = value - (stepBaseline ?: (value - 1f))
            offer(session("pedometer"), JSONObject().put("steps", steps.toDouble()))
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }
    private val motionListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            when (event.sensor.type) {
                Sensor.TYPE_LINEAR_ACCELERATION -> linear = axes(event)
                Sensor.TYPE_ACCELEROMETER -> accel = axes(event)
                Sensor.TYPE_GRAVITY -> gravityAxes = axes(event)
                Sensor.TYPE_GYROSCOPE -> gyro = axes(event)
                Sensor.TYPE_ROTATION_VECTOR -> rotation = rotationOf(event)
            }
            emitMotion()
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }

    fun invoke(context: Context, method: String, payloadJson: String): String {
        appContext = context.applicationContext
        val parsed = split(method) ?: return err("method_not_found", "Unknown sensors method '$method'")
        val payload = payload(payloadJson)
        return if (parsed.first == "pedometer") pedometer(context, parsed.second, payload)
        else device(context, parsed.first, parsed.second, payload)
    }

    private fun device(context: Context, sensor: String, op: String, payload: JSONObject): String {
        return when (op) {
            "is_available" -> ok(available(context, sensor))
            "get_permissions" -> ok(permission(context, sensor, false))
            "request_permissions" -> ok(permission(context, sensor, true))
            "set_update_interval" -> setInterval(context, sensor, payload)
            "add_listener" -> addListener(context, sensor)
            "remove_subscription" -> remove(context, sensor, payload.optString("id", ""))
            "remove_all_listeners" -> removeAll(context, sensor)
            "has_listeners" -> ok(synchronized(gate) { session(sensor).ids.isNotEmpty() })
            "get_listener_count" -> ok(synchronized(gate) { session(sensor).ids.size })
            "take_updates" -> ok(drain(sensor))
            else -> err("method_not_found", "Unknown sensors method '${sensor}_$op'")
        }
    }

    private fun pedometer(context: Context, op: String, payload: JSONObject): String {
        return when (op) {
            "is_available" -> ok(available(context, "pedometer"))
            "get_permissions" -> ok(activityPermission(context, false))
            "request_permissions" -> ok(activityPermission(context, true))
            "get_step_count" -> stepCount(payload)
            "watch_step_count" -> addListener(context, "pedometer")
            "remove_subscription" -> remove(context, "pedometer", payload.optString("id", ""))
            "take_updates" -> ok(drain("pedometer"))
            else -> err("method_not_found", "Unknown sensors method 'pedometer_$op'")
        }
    }

    private fun available(context: Context, sensor: String): Boolean {
        val manager = manager(context) ?: return false
        return when (sensor) {
            "accelerometer" -> manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null
            "gyroscope" -> manager.getDefaultSensor(Sensor.TYPE_GYROSCOPE) != null
            "magnetometer" -> manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) != null
            "magnetometer_uncalibrated" -> manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED) != null
            "barometer" -> manager.getDefaultSensor(Sensor.TYPE_PRESSURE) != null
            "light_sensor" -> manager.getDefaultSensor(Sensor.TYPE_LIGHT) != null
            "pedometer" -> manager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null
            "device_motion" -> motionSensorTypes.all { manager.getDefaultSensor(it) != null }
            else -> false
        }
    }

    private fun setInterval(context: Context, sensor: String, payload: JSONObject): String {
        if (!available(context, sensor)) return err("unavailable", "${label(sensor)} is not available.")
        if (!payload.has("interval_ms")) {
            return err("invalid_interval", "interval_ms must be a non-negative number of milliseconds.")
        }
        val intervalMs = payload.optDouble("interval_ms")
        if (!intervalMs.isFinite() || intervalMs < 0) {
            return err("invalid_interval", "interval_ms must be a non-negative number of milliseconds.")
        }
        val current = session(sensor)
        current.intervalUs = samplingUs(intervalMs)
        if (sensor == "device_motion") motionIntervalMs = intervalMs
        if (current.listening) {
            stopHardware(context, sensor)
            current.listening = false
            startHardware(context, sensor)
        }
        return ok(null)
    }

    private fun addListener(context: Context, sensor: String): String {
        if (!available(context, sensor)) return err("unavailable", "${label(sensor)} is not available.")
        if ((sensor == "device_motion" || sensor == "pedometer") && !activityGranted(context)) {
            return err("permission_denied", "Activity recognition permission was denied.")
        }
        val current = session(sensor)
        val id = UUID.randomUUID().toString()
        val first = synchronized(gate) {
            val empty = current.ids.isEmpty()
            current.ids.add(id)
            empty
        }
        if (first) {
            if (sensor == "pedometer") stepBaseline = null
            startHardware(context, sensor)
        }
        return ok(JSONObject().put("id", id))
    }

    private fun remove(context: Context, sensor: String, id: String): String {
        if (id.isEmpty()) return err("invalid_subscription", "Subscription id is required.")
        val current = session(sensor)
        val stop = synchronized(gate) {
            current.ids.remove(id)
            current.ids.isEmpty()
        }
        if (stop) stopHardware(context, sensor)
        return ok(null)
    }

    private fun removeAll(context: Context, sensor: String): String {
        val current = session(sensor)
        synchronized(gate) { current.ids.clear() }
        stopHardware(context, sensor)
        return ok(null)
    }

    private fun startHardware(context: Context, sensor: String) {
        val manager = manager(context) ?: return
        val current = session(sensor)
        if (current.listening) return
        when (sensor) {
            "accelerometer" -> register(manager, Sensor.TYPE_ACCELEROMETER, current, accelerometerListener)
            "gyroscope" -> register(manager, Sensor.TYPE_GYROSCOPE, current, gyroscopeListener)
            "magnetometer" -> register(manager, Sensor.TYPE_MAGNETIC_FIELD, current, magnetometerListener)
            "magnetometer_uncalibrated" -> register(manager, Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED, current, uncalibratedListener)
            "barometer" -> register(manager, Sensor.TYPE_PRESSURE, current, barometerListener)
            "light_sensor" -> register(manager, Sensor.TYPE_LIGHT, current, lightListener)
            "pedometer" -> register(manager, Sensor.TYPE_STEP_COUNTER, current, pedometerListener)
            "device_motion" -> {
                for (type in motionSensorTypes) register(manager, type, current, motionListener)
            }
        }
    }

    private fun register(manager: SensorManager, type: Int, current: Session, listener: SensorEventListener) {
        val sensor = manager.getDefaultSensor(type) ?: return
        manager.registerListener(listener, sensor, current.intervalUs)
        current.listening = true
    }

    private fun stopHardware(context: Context, sensor: String) {
        val manager = manager(context) ?: return
        val current = session(sensor)
        if (!current.listening && sensor != "device_motion") return
        when (sensor) {
            "accelerometer" -> manager.unregisterListener(accelerometerListener)
            "gyroscope" -> manager.unregisterListener(gyroscopeListener)
            "magnetometer" -> manager.unregisterListener(magnetometerListener)
            "magnetometer_uncalibrated" -> manager.unregisterListener(uncalibratedListener)
            "barometer" -> manager.unregisterListener(barometerListener)
            "light_sensor" -> manager.unregisterListener(lightListener)
            "pedometer" -> manager.unregisterListener(pedometerListener)
            "device_motion" -> manager.unregisterListener(motionListener)
        }
        current.listening = false
    }

    private fun emitMotion() {
        val now = SystemClock.elapsedRealtime()
        if (now - lastMotionAt < motionIntervalMs) return
        if (linear == null && accel == null && gyro == null && rotation == null) return
        lastMotionAt = now
        val including = if (accel != null && gravityAxes != null) {
            vector(accel!!.x - 2 * gravityAxes!!.x, accel!!.y - 2 * gravityAxes!!.y, accel!!.z - 2 * gravityAxes!!.z, accel!!.timestamp)
        } else {
            null
        }
        val rate = gyro?.let {
            JSONObject()
                .put("alpha", Math.toDegrees(it.x))
                .put("beta", Math.toDegrees(it.y))
                .put("gamma", Math.toDegrees(it.z))
                .put("timestamp", it.timestamp)
        }
        val sample = JSONObject()
            .put("acceleration", linear?.toJson() ?: JSONObject.NULL)
            .put("acceleration_including_gravity", including ?: JSONObject.NULL)
            .put("rotation", rotation ?: JSONObject.NULL)
            .put("rotation_rate", rate ?: JSONObject.NULL)
            .put("interval", motionIntervalMs)
            .put("orientation", orientation())
        offer(session("device_motion"), sample)
    }

    private fun stepCount(payload: JSONObject): String {
        if (!payload.has("start") || !payload.has("end")) {
            return err("invalid_range", "Pedometer start and end must be unix milliseconds.")
        }
        val start = payload.optDouble("start")
        val end = payload.optDouble("end")
        if (!start.isFinite() || !end.isFinite() || start > end) {
            return err("invalid_range", "Pedometer start must precede end.")
        }
        return err("unavailable", "Getting step count for a date range is not supported on Android.")
    }

    private fun permission(context: Context, sensor: String, ask: Boolean): JSONObject {
        if (sensor == "device_motion") return activityPermission(context, ask)
        return grantedPermission(true)
    }

    private fun activityPermission(context: Context, ask: Boolean): JSONObject {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return grantedPermission(true)
        if (activityGranted(context)) return grantedPermission(true)
        if (ask && context is Activity) {
            context.requestPermissions(arrayOf(Manifest.permission.ACTIVITY_RECOGNITION), 0x5E05)
        }
        return permissionBody("denied", false, true)
    }

    private fun activityGranted(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
        return context.checkSelfPermission(Manifest.permission.ACTIVITY_RECOGNITION) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun session(sensor: String): Session {
        synchronized(gate) {
            return sessions.getOrPut(sensor) { Session() }
        }
    }

    private fun drain(sensor: String): JSONArray {
        val current = session(sensor)
        val array = JSONArray()
        synchronized(gate) {
            for (sample in current.samples) array.put(sample)
            current.samples.clear()
        }
        return array
    }

    fun record(sensor: String, sample: JSONObject) {
        offer(session(sensor), sample)
    }

    private fun offer(current: Session, sample: JSONObject) {
        synchronized(gate) {
            if (current.ids.isEmpty()) return
            current.samples.addLast(sample)
            while (current.samples.size > BUFFER_LIMIT) current.samples.removeFirst()
        }
    }

    private fun orientation(): Int {
        val context = appContext ?: return 0
        val rotation = displayRotation(context)
        return when (rotation) {
            Surface.ROTATION_90 -> 90
            Surface.ROTATION_180 -> 180
            Surface.ROTATION_270 -> -90
            else -> 0
        }
    }

    @Suppress("DEPRECATION")
    private fun displayRotation(context: Context): Int {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && context is Activity) {
            return context.display?.rotation ?: Surface.ROTATION_0
        }
        val window = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return Surface.ROTATION_0
        return window.defaultDisplay.rotation
    }

    private fun manager(context: Context): SensorManager? {
        return context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    }
}

private class Session {
    val ids = LinkedHashSet<String>()
    val samples = ArrayDeque<JSONObject>()
    var intervalUs = 100_000
    var listening = false
}

private class AxisListener(
    private val sensor: String,
    private val build: (SensorEvent) -> JSONObject?,
) : SensorEventListener {
    override fun onSensorChanged(event: SensorEvent) {
        val sample = build(event) ?: return
        Host.record(sensor, sample)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}

private data class Axes(val x: Double, val y: Double, val z: Double, val timestamp: Double) {
    fun toJson(): JSONObject = vector(x, y, z, timestamp)
}

private fun axes(event: SensorEvent): Axes? {
    if (event.values.size < 3) return null
    return Axes(event.values[0].toDouble(), event.values[1].toDouble(), event.values[2].toDouble(), seconds(event))
}

private fun rotationOf(event: SensorEvent): JSONObject? {
    return try {
        val matrix = FloatArray(9)
        val result = FloatArray(3)
        SensorManager.getRotationMatrixFromVector(matrix, event.values)
        SensorManager.getOrientation(matrix, result)
        JSONObject()
            .put("alpha", (-result[0]).toDouble())
            .put("beta", (-result[1]).toDouble())
            .put("gamma", result[2].toDouble())
            .put("timestamp", seconds(event))
    } catch (_: RuntimeException) {
        null
    }
}

private fun vector(x: Double, y: Double, z: Double, timestamp: Double): JSONObject {
    return JSONObject().put("x", x).put("y", y).put("z", z).put("timestamp", timestamp)
}

private fun seconds(event: SensorEvent): Double = event.timestamp / 1_000_000_000.0

private fun samplingUs(intervalMs: Double): Int {
    if (!intervalMs.isFinite() || intervalMs <= 0) return SensorManager.SENSOR_DELAY_FASTEST
    return (intervalMs * 1000).toInt().coerceAtLeast(0)
}

private fun split(method: String): Pair<String, String>? {
    if (method.startsWith("pedometer_")) {
        val op = method.removePrefix("pedometer_")
        return if (op in pedometerOps) "pedometer" to op else null
    }
    for (sensor in deviceSensors) {
        val prefix = "${sensor}_"
        if (method.startsWith(prefix)) {
            val op = method.removePrefix(prefix)
            return if (op in deviceOps) sensor to op else null
        }
    }
    return null
}

private fun label(sensor: String) = sensor.replace('_', ' ')

private fun payload(json: String): JSONObject {
    return try {
        JSONObject(json)
    } catch (_: Exception) {
        JSONObject()
    }
}

private fun grantedPermission(canAskAgain: Boolean): JSONObject {
    return permissionBody("granted", true, canAskAgain)
}

private fun permissionBody(status: String, granted: Boolean, canAskAgain: Boolean): JSONObject {
    return JSONObject()
        .put("status", status)
        .put("expires", "never")
        .put("granted", granted)
        .put("can_ask_again", canAskAgain)
}

private fun ok(value: Any?): String {
    return JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()
}

private fun err(code: String, message: String): String {
    return JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
