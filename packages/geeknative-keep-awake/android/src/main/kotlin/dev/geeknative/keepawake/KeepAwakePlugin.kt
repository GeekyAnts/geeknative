package dev.geeknative.keepawake

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import kotlin.coroutines.resume

/**
 * Host plugin for `geeknative_keep_awake`. One `invoke` entry, same JSON envelope as a native module.
 */
object KeepAwakePlugin {
    private val tags = mutableSetOf<String>()

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            HostActivity.install(context)
            when (method) {
                "is_available" -> ok(true)
                "activate" -> activate(context, payloadJson)
                "deactivate" -> deactivate(context, payloadJson)
                else -> err("method_not_found", "Unknown keep awake method '$method'")
            }
        }
    }

    internal fun reapply(activity: Activity) {
        if (tags.isNotEmpty()) apply(activity)
    }

    private fun activate(context: Context, payloadJson: String): String {
        val tag = tagOf(payloadJson) ?: return err("invalid_argument", "keep awake tag must not be empty")
        val activity = HostActivity.resolve(context)
            ?: return err("keep_awake_unavailable", "No resumed activity to keep awake")
        tags.add(tag)
        apply(activity)
        return ok(null)
    }

    private fun deactivate(context: Context, payloadJson: String): String {
        val tag = tagOf(payloadJson) ?: return err("invalid_argument", "keep awake tag must not be empty")
        if (!tags.remove(tag)) return err("tag_not_active", "There is no active keep awake with tag '$tag'")
        HostActivity.resolve(context)?.let { apply(it) }
        return ok(null)
    }

    private fun apply(activity: Activity) {
        if (tags.isEmpty()) activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun tagOf(payloadJson: String): String? {
        val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
        if (!payload.has("tag")) return "geeknative-keep-awake"
        val tag = payload.optString("tag", "")
        return tag.takeIf { it.isNotEmpty() }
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
