package dev.geeknative.brightness

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.math.roundToInt

/**
 * Host plugin for `geeknative_brightness`. One `invoke` entry, same JSON envelope as a native module.
 */
object BrightnessPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            when (method) {
                "request_permission" -> ok(requestPermission(context))
                "get_permission" -> ok(permission(context))
                "is_available" -> ok(true)
                "get_brightness" -> getBrightness(context)
                "set_brightness" -> setBrightness(context, payloadJson)
                "get_system_brightness" -> getSystemBrightness(context)
                "set_system_brightness" -> setSystemBrightness(context, payloadJson)
                "get_system_brightness_mode" -> getSystemMode(context)
                "set_system_brightness_mode" -> setSystemMode(context, payloadJson)
                "is_using_system_brightness" -> usingSystem(context)
                "restore_system_brightness" -> restore(context)
                else -> err("method_not_found", "Unknown brightness method '$method'")
            }
        }
    }

    private fun permission(context: Context): String {
        return if (Settings.System.canWrite(context)) "granted" else "denied"
    }

    private fun requestPermission(context: Context): String {
        if (Settings.System.canWrite(context)) return "granted"
        val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
        return "denied"
    }

    private fun getBrightness(context: Context): String {
        val activity = context as? Activity
            ?: return err("brightness_unavailable", "The host Context is not an Activity")
        val windowLevel = activity.window.attributes.screenBrightness
        if (windowLevel >= 0f) return ok(windowLevel.toDouble().coerceIn(0.0, 1.0))
        return getSystemBrightness(context)
    }

    private fun setBrightness(context: Context, payloadJson: String): String {
        val value = brightnessValue(payloadJson) ?: return invalidBrightness()
        val activity = context as? Activity
            ?: return err("brightness_unavailable", "The host Context is not an Activity")
        val attributes = activity.window.attributes
        attributes.screenBrightness = value.toFloat()
        activity.window.attributes = attributes
        return ok(null)
    }

    private fun getSystemBrightness(context: Context): String {
        val raw = runCatching {
            Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
        }.getOrNull() ?: return err("brightness_unavailable", "System brightness is not available")
        return ok((raw / 255.0).coerceIn(0.0, 1.0))
    }

    private fun setSystemBrightness(context: Context, payloadJson: String): String {
        val value = brightnessValue(payloadJson) ?: return invalidBrightness()
        if (!Settings.System.canWrite(context)) {
            return err("permission_denied", "WRITE_SETTINGS was not granted")
        }
        val raw = (value * 255.0).roundToInt().coerceIn(0, 255)
        val wroteLevel = Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, raw)
        val wroteMode = Settings.System.putInt(
            context.contentResolver,
            Settings.System.SCREEN_BRIGHTNESS_MODE,
            Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL,
        )
        if (!wroteLevel || !wroteMode) return err("brightness_unavailable", "Could not set system brightness")
        return ok(null)
    }

    private fun getSystemMode(context: Context): String {
        if (!Settings.System.canWrite(context)) return err("permission_denied", "WRITE_SETTINGS was not granted")
        val mode = Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, -1)
        return ok(modeName(mode))
    }

    private fun setSystemMode(context: Context, payloadJson: String): String {
        val mode = stringField(payloadJson, "mode")
        val stored = when (mode) {
            "automatic" -> Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
            "manual" -> Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            else -> return err("invalid_argument", "brightness mode must be automatic or manual")
        }
        if (!Settings.System.canWrite(context)) return err("permission_denied", "WRITE_SETTINGS was not granted")
        val wrote = Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, stored)
        if (!wrote) return err("brightness_unavailable", "Could not set the brightness mode")
        return ok(null)
    }

    private fun usingSystem(context: Context): String {
        val activity = context as? Activity
            ?: return err("brightness_unavailable", "The host Context is not an Activity")
        return ok(activity.window.attributes.screenBrightness < 0f)
    }

    private fun restore(context: Context): String {
        val activity = context as? Activity
            ?: return err("brightness_unavailable", "The host Context is not an Activity")
        val attributes = activity.window.attributes
        attributes.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        activity.window.attributes = attributes
        return ok(null)
    }

    private fun modeName(mode: Int): String = when (mode) {
        Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC -> "automatic"
        Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL -> "manual"
        else -> "unknown"
    }

    private fun brightnessValue(payloadJson: String): Double? {
        val value = numberField(payloadJson, "brightness") ?: return null
        if (value < 0.0 || value > 1.0) return null
        return value
    }

    private fun numberField(payloadJson: String, key: String): Double? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        if (!payload.has(key) || payload.isNull(key)) return null
        val value = payload.optDouble(key, Double.NaN)
        return value.takeIf { !it.isNaN() }
    }

    private fun stringField(payloadJson: String, key: String): String? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        val value = payload.optString(key, "")
        return value.takeIf { it.isNotEmpty() }
    }

    private fun invalidBrightness(): String = err("invalid_argument", "brightness must be a number between 0 and 1")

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
