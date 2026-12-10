package dev.geeknative.device

import android.app.ActivityManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.hypot

/**
 * Host plugin for `geeknative_device`. One `invoke` entry, same JSON envelope as a native module.
 */
object DevicePlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "get_info" -> ok(info(context))
            "get_device_type" -> ok(deviceType(context))
            "get_uptime" -> ok(SystemClock.elapsedRealtime().toDouble())
            "get_max_memory" -> ok(Runtime.getRuntime().maxMemory())
            "get_platform_features" -> ok(features(context))
            "has_platform_feature" -> hasFeature(context, payloadJson)
            "is_rooted_experimental" -> ok(rooted())
            "is_sideloading_enabled" -> ok(sideloading(context))
            else -> err("method_not_found", "Unknown device method '$method'")
        }
    }

    private fun info(context: Context): JSONObject {
        val abis = Build.SUPPORTED_ABIS.filter { it.isNotBlank() }
        return JSONObject()
            .put("brand", text(Build.BRAND))
            .put("design_name", text(Build.DEVICE))
            .put("device_name", text(deviceName(context)))
            .put("device_type", deviceType(context))
            .put("is_device", !emulator())
            .put("manufacturer", text(Build.MANUFACTURER))
            .put("model_id", JSONObject.NULL)
            .put("model_name", text(Build.MODEL))
            .put("os_build_fingerprint", text(Build.FINGERPRINT))
            .put("os_build_id", text(Build.DISPLAY))
            .put("os_internal_build_id", text(Build.ID))
            .put("os_name", text(osName()))
            .put("os_version", text(Build.VERSION.RELEASE))
            .put("platform_api_level", Build.VERSION.SDK_INT)
            .put("product_name", text(Build.PRODUCT))
            .put("supported_cpu_architectures", if (abis.isEmpty()) JSONObject.NULL else JSONArray(abis))
            .put("total_memory", totalMemory(context))
    }

    private fun deviceType(context: Context): String {
        val uiMode = context.resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK
        if (uiMode == Configuration.UI_MODE_TYPE_TELEVISION) return "tv"
        val metrics = context.resources.displayMetrics
        if (metrics.xdpi <= 0f || metrics.ydpi <= 0f) return "unknown"
        val width = metrics.widthPixels / metrics.xdpi
        val height = metrics.heightPixels / metrics.ydpi
        val diagonal = hypot(width.toDouble(), height.toDouble())
        return when {
            diagonal in 3.0..6.9 -> "phone"
            diagonal in 7.0..18.0 -> "tablet"
            else -> "unknown"
        }
    }

    private fun deviceName(context: Context): String? {
        val global = if (Build.VERSION.SDK_INT >= 25) {
            runCatching { Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) }.getOrNull()
        } else {
            null
        }
        if (!global.isNullOrBlank()) return global
        return runCatching { Settings.Secure.getString(context.contentResolver, "bluetooth_name") }.getOrNull()
    }

    private fun osName(): String {
        val base = Build.VERSION.BASE_OS
        return if (base.isNullOrBlank()) "Android" else base
    }

    private fun totalMemory(context: Context): Any {
        val manager = context.getSystemService(ActivityManager::class.java) ?: return JSONObject.NULL
        val info = ActivityManager.MemoryInfo()
        manager.getMemoryInfo(info)
        return if (info.totalMem > 0) info.totalMem else JSONObject.NULL
    }

    private fun features(context: Context): JSONArray {
        val names = context.packageManager.systemAvailableFeatures.mapNotNull { feature -> feature.name }
        return JSONArray(names)
    }

    private fun hasFeature(context: Context, payloadJson: String): String {
        val feature = stringField(payloadJson, "feature")
            ?: return err("invalid_argument", "feature must be a non-empty string")
        return ok(context.packageManager.hasSystemFeature(feature))
    }

    /** Looks for `su` on disk. A stock device can have one of these paths, and a rooted device can hide them. */
    private fun rooted(): Boolean {
        val paths = listOf(
            "/system/app/Superuser.apk",
            "/sbin/su",
            "/system/bin/su",
            "/system/xbin/su",
            "/data/local/xbin/su",
            "/data/local/bin/su",
            "/system/sd/xbin/su",
            "/system/bin/failsafe/su",
            "/data/local/su",
        )
        return paths.any { path -> File(path).exists() }
    }

    private fun sideloading(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= 26) {
            runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)
        } else {
            @Suppress("DEPRECATION")
            Settings.Secure.getInt(context.contentResolver, Settings.Secure.INSTALL_NON_MARKET_APPS, 0) == 1
        }
    }

    private fun emulator(): Boolean {
        val fingerprint = Build.FINGERPRINT
        val model = Build.MODEL
        return fingerprint.startsWith("generic")
            || fingerprint.startsWith("unknown")
            || fingerprint.contains("emulator")
            || model.contains("google_sdk")
            || model.contains("Emulator")
            || model.contains("Android SDK built for x86")
            || Build.MANUFACTURER.contains("Genymotion")
            || (Build.BRAND.startsWith("generic") && Build.DEVICE.startsWith("generic"))
            || Build.HARDWARE.contains("goldfish")
            || Build.HARDWARE.contains("ranchu")
    }

    private fun text(value: String?): Any {
        return value?.takeIf { it.isNotBlank() } ?: JSONObject.NULL
    }

    private fun stringField(payloadJson: String, key: String): String? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        val value = payload.optString(key, "")
        return value.takeIf { it.isNotEmpty() }
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
