package dev.geeknative.devtools

import android.content.Context
import org.json.JSONObject

/**
 * Host plugin for `geeknative_devtools`. One `invoke` entry, same JSON envelope as the other packages.
 */
object DevToolsPlugin {
    fun invoke(context: Context, method: String, payloadJson: String): String {
        if (payloadJson.isNotEmpty()) {
            val parsed = runCatching { JSONObject(payloadJson) }
            if (parsed.isFailure && payloadJson.trim() != "{}") {
                val array = runCatching { org.json.JSONArray(payloadJson) }
                if (array.isFailure) return err("invalid_payload", "DevTools payload is not JSON")
            }
        }
        return when (method) {
            "snapshot" -> ok(ComponentTracker.snapshot())
            "reset" -> {
                ComponentTracker.reset()
                ok(null)
            }
            "pause" -> {
                ComponentTracker.pause()
                ok(null)
            }
            "resume" -> {
                ComponentTracker.resume()
                ok(null)
            }
            else -> err("method_not_found", "Unknown devtools method '$method'")
        }
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
