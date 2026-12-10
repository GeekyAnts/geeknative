package dev.geeknative.battery

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import org.json.JSONObject

/**
 * Host plugin for `geeknative_battery`. One `invoke` entry, same JSON envelope as a native module.
 */
object BatteryPlugin {
    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "is_available" -> ok(true)
            "get_battery_level" -> ok(level(context))
            "get_battery_state" -> ok(state(context))
            "is_low_power_mode_enabled" -> ok(lowPower(context))
            "get_power_state" -> ok(powerState(context))
            "is_battery_optimization_enabled" -> ok(optimization(context))
            else -> err("method_not_found", "Unknown battery method '$method'")
        }
    }

    private fun sticky(context: Context): Intent? {
        val filter = IntentFilter(Intent.ACTION_BATTERY_CHANGED)
        return if (Build.VERSION.SDK_INT >= 33) {
            context.registerReceiver(null, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(null, filter)
        }
    }

    private fun level(context: Context): Double {
        val intent = sticky(context) ?: return -1.0
        val raw = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        if (raw < 0 || scale <= 0) return -1.0
        return raw.toDouble() / scale.toDouble()
    }

    private fun state(context: Context): String {
        val intent = sticky(context) ?: return "unknown"
        return when (intent.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN)) {
            BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
            BatteryManager.BATTERY_STATUS_DISCHARGING -> "unplugged"
            BatteryManager.BATTERY_STATUS_FULL -> "full"
            BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "not_charging"
            else -> "unknown"
        }
    }

    private fun lowPower(context: Context): Boolean {
        val manager = context.getSystemService(PowerManager::class.java) ?: return false
        return manager.isPowerSaveMode
    }

    private fun optimization(context: Context): Boolean {
        val manager = context.getSystemService(PowerManager::class.java) ?: return false
        return !manager.isIgnoringBatteryOptimizations(context.packageName)
    }

    private fun powerState(context: Context): JSONObject = JSONObject()
        .put("battery_level", level(context))
        .put("battery_state", state(context))
        .put("low_power_mode", lowPower(context))

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
