package dev.geeknative.screenorientation

import android.content.Context
import android.content.pm.ActivityInfo
import android.os.Handler
import android.os.Looper
import android.view.Surface
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import kotlin.coroutines.resume

/**
 * Host plugin for `geeknative_screen_orientation`. One `invoke` entry, same JSON envelope as a native module.
 */
object ScreenOrientationPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            HostActivity.install(context)
            when (method) {
                "get_orientation" -> orientation(context)
                "get_orientation_lock" -> orientationLock(context)
                "lock" -> lock(context, payloadJson)
                "unlock" -> lock(context, """{"lock":"default"}""")
                "supports_orientation_lock" -> supports(payloadJson)
                else -> err("method_not_found", "Unknown screen orientation method '$method'")
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun orientation(context: Context): String {
        val activity = HostActivity.resolve(context)
            ?: return err("orientation_unavailable", "No resumed activity to read orientation from")
        val display = activity.windowManager.defaultDisplay
        return ok(screenOrientation(display.rotation, display.width, display.height))
    }

    private fun orientationLock(context: Context): String {
        val activity = HostActivity.resolve(context)
            ?: return err("orientation_unavailable", "No resumed activity to read the orientation lock from")
        return ok(platformToLock(activity.requestedOrientation))
    }

    private fun lock(context: Context, payloadJson: String): String {
        val policy = stringField(payloadJson, "lock")
            ?: return err("invalid_argument", "orientation lock must be a known policy")
        val platform = lockToPlatform(policy)
            ?: return err("invalid_argument", "orientation lock must be a known policy")
        val activity = HostActivity.resolve(context)
            ?: return err("orientation_unavailable", "No resumed activity to lock")
        activity.requestedOrientation = platform
        return ok(null)
    }

    private fun supports(payloadJson: String): String {
        val policy = stringField(payloadJson, "lock")
            ?: return err("invalid_argument", "orientation lock must be a known policy")
        if (policy == "other" || policy == "unknown") return ok(false)
        if (lockToPlatform(policy) == null) return err("invalid_argument", "orientation lock must be a known policy")
        return ok(true)
    }

    internal fun screenOrientation(rotation: Int, width: Int, height: Int): String {
        val portraitNatural = ((rotation == Surface.ROTATION_0 || rotation == Surface.ROTATION_180) && height > width) ||
            ((rotation == Surface.ROTATION_90 || rotation == Surface.ROTATION_270) && width > height)
        return if (portraitNatural) {
            when (rotation) {
                Surface.ROTATION_0 -> "portrait_up"
                Surface.ROTATION_90 -> "landscape_right"
                Surface.ROTATION_180 -> "portrait_down"
                Surface.ROTATION_270 -> "landscape_left"
                else -> "unknown"
            }
        } else {
            when (rotation) {
                Surface.ROTATION_0 -> "landscape_right"
                Surface.ROTATION_90 -> "portrait_down"
                Surface.ROTATION_180 -> "landscape_left"
                Surface.ROTATION_270 -> "portrait_up"
                else -> "unknown"
            }
        }
    }

    internal fun lockToPlatform(lock: String): Int? = when (lock) {
        "default" -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        "all" -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
        "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        "portrait_up" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        "portrait_down" -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT
        "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        "landscape_left" -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE
        "landscape_right" -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        else -> null
    }

    internal fun platformToLock(value: Int): String = when (value) {
        ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED -> "default"
        ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR -> "all"
        ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT -> "portrait"
        ActivityInfo.SCREEN_ORIENTATION_PORTRAIT -> "portrait_up"
        ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT -> "portrait_down"
        ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE -> "landscape"
        ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE -> "landscape_left"
        ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE -> "landscape_right"
        else -> "other"
    }

    private fun stringField(payloadJson: String, key: String): String? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        val value = payload.optString(key, "")
        return value.takeIf { it.isNotEmpty() }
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
