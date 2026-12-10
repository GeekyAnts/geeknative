package dev.geeknative.haptic

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import org.json.JSONObject

/**
 * Host plugin for `geeknative_haptic`. One `invoke` entry, same JSON envelope as a native module.
 */
object HapticPlugin {
    fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "impact" -> impact(context, payloadJson)
            "notification" -> notification(context, payloadJson)
            "selection" -> play(context, Pulse.Predefined(effect = "tick", fallbackMs = 10))
            else -> err("method_not_found", "Unknown haptic method '$method'")
        }
    }

    private fun impact(context: Context, payloadJson: String): String {
        val style = stringField(payloadJson, "style")
            ?: return err("invalid_payload", "impact style must be light, medium, or heavy")
        val pulse = when (style) {
            "light" -> Pulse.Predefined(effect = "tick", fallbackMs = 10)
            "medium" -> Pulse.Predefined(effect = "click", fallbackMs = 20)
            "heavy" -> Pulse.Predefined(effect = "heavy_click", fallbackMs = 40)
            else -> return err("invalid_payload", "impact style must be light, medium, or heavy")
        }
        return play(context, pulse)
    }

    private fun notification(context: Context, payloadJson: String): String {
        val kind = stringField(payloadJson, "kind")
            ?: return err("invalid_payload", "notification kind must be success, warning, or error")
        val pulse = when (kind) {
            "success" -> Pulse.Predefined(effect = "double_click", fallbackMs = 10, waveform = longArrayOf(10, 40, 20))
            "warning" -> Pulse.Predefined(effect = "click", fallbackMs = 30)
            "error" -> Pulse.Predefined(effect = "heavy_click", fallbackMs = 40, waveform = longArrayOf(40, 30, 40))
            else -> return err("invalid_payload", "notification kind must be success, warning, or error")
        }
        return play(context, pulse)
    }

    private fun play(context: Context, pulse: Pulse): String {
        val vibrator = vibrator(context) ?: return ok()
        if (!vibrator.hasVibrator()) return ok()
        if (Build.VERSION.SDK_INT >= 29) {
            vibrator.vibrate(VibrationEffect.createPredefined(predefined(pulse.effect)))
        } else if (pulse.waveform != null && Build.VERSION.SDK_INT >= 26) {
            vibrator.vibrate(VibrationEffect.createWaveform(androidWaveform(pulse.waveform), -1))
        } else if (pulse.waveform != null) {
            @Suppress("DEPRECATION")
            vibrator.vibrate(androidWaveform(pulse.waveform), -1)
        } else if (Build.VERSION.SDK_INT >= 26) {
            vibrator.vibrate(VibrationEffect.createOneShot(pulse.fallbackMs, VibrationEffect.DEFAULT_AMPLITUDE))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(pulse.fallbackMs)
        }
        return ok()
    }

    @Suppress("NewApi")
    private fun predefined(effect: String): Int {
        return when (effect) {
            "tick" -> VibrationEffect.EFFECT_TICK
            "heavy_click" -> VibrationEffect.EFFECT_HEAVY_CLICK
            "double_click" -> VibrationEffect.EFFECT_DOUBLE_CLICK
            else -> VibrationEffect.EFFECT_CLICK
        }
    }

    /** Web patterns are on, off, on. Android timings start with a delay. */
    private fun androidWaveform(pattern: LongArray): LongArray {
        return longArrayOf(0) + pattern
    }

    @Suppress("NewApi")
    private fun vibrator(context: Context): Vibrator? {
        return if (Build.VERSION.SDK_INT >= 31) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    private fun stringField(payloadJson: String, key: String): String? {
        val value = runCatching { JSONObject(payloadJson).optString(key, "") }.getOrNull() ?: return null
        return value.takeIf { it.isNotEmpty() }
    }

    private fun ok(): String = JSONObject().put("ok", true).put("data", JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()

    private class Pulse(
        val effect: String,
        val fallbackMs: Long,
        val waveform: LongArray? = null,
    ) {
        companion object {
            fun Predefined(effect: String, fallbackMs: Long, waveform: LongArray? = null) =
                Pulse(effect, fallbackMs, waveform)
        }
    }
}
