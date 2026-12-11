package dev.geeknative.hinge

import android.app.Activity
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import kotlin.coroutines.resume

/**
 * Host plugin for `geeknative_hinge`. One `invoke` entry, same JSON envelope as a native module.
 */
object HingePlugin : SensorEventListener {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var angle: Float? = null
    private var foldingState: FoldingFeature.State? = null
    private var listening = false
    private var windowJob: Job? = null
    private var watched: Activity? = null

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            when (method) {
                "is_available" -> ok(available())
                "get_hinge" -> hinge(context)
                else -> err("method_not_found", "Unknown hinge method '$method'")
            }
        }
    }

    private fun available(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R

    private fun hinge(context: Context): String {
        if (!available()) return ok(null)
        watch(context)
        return ok(hingePayload(angle, statusName(foldingState)))
    }

    private fun watch(context: Context) {
        val manager = context.getSystemService(SensorManager::class.java)
        if (!listening && manager != null) {
            val sensor = manager.getDefaultSensor(Sensor.TYPE_HINGE_ANGLE)
            if (sensor != null) {
                listening = manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)
            }
        }
        val activity = context as? Activity ?: return
        if (windowJob?.isActive == true && watched === activity) return
        windowJob?.cancel()
        watched = activity
        windowJob = scope.launch {
            runCatching {
                WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { info ->
                    foldingState = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()?.state
                }
            }
        }
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type == Sensor.TYPE_HINGE_ANGLE && event.values.isNotEmpty()) {
            angle = event.values[0]
        }
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

    internal fun statusName(state: FoldingFeature.State?): String = when (state) {
        FoldingFeature.State.FLAT -> "fully_open"
        FoldingFeature.State.HALF_OPENED -> "partially_open"
        else -> "unknown"
    }

    internal fun hingePayload(angle: Float?, status: String): JSONObject? {
        val degrees = angle ?: return null
        return JSONObject().put("angle", degrees.toDouble()).put("status", status)
    }

    private suspend fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        return suspendCancellableCoroutine { continuation ->
            Handler(Looper.getMainLooper()).post {
                if (continuation.isActive) continuation.resume(block())
            }
        }
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
