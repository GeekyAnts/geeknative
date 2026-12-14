package dev.geeknative.sharing

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject

/**
 * Host plugin for `geeknative_sharing`. One `invoke` entry, same JSON envelope as a native module.
 * `share` opens the system chooser and resolves when it closes.
 */
object SharingPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "is_available" -> ok(true)
            "share" -> share(context, payloadJson)
            else -> err("method_not_found", "Unknown sharing method '$method'")
        }
    }

    private suspend fun share(context: Context, payloadJson: String): String {
        val parsed = SharingIntents.parse(payloadJson) ?: return err("invalid_payload", "share payload is not JSON")
        val file = when (val resolved = SharingIntents.localFile(parsed.url)) {
            is LocalFile.Ok -> resolved.file
            is LocalFile.Rejected -> return err(resolved.code, resolved.message)
        }
        if (!SharingSession.tryBegin()) {
            return err("sharing_in_progress", "Another share request is being processed now.")
        }
        return try {
            suspendCancellableCoroutine { continuation ->
                val request = SharingSession.attach(file, parsed.mimeType, parsed.dialogTitle, continuation)
                continuation.invokeOnCancellation { SharingSession.abandon(request.id) }
                val app = context.applicationContext
                Handler(Looper.getMainLooper()).post {
                    try {
                        app.startActivity(
                            Intent(app, SharingActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                        )
                    } catch (error: Exception) {
                        request.fail(error)
                    }
                }
            }
            ok(null)
        } catch (error: Exception) {
            err("unavailable", "Failed to share the file: ${error.message}")
        } finally {
            SharingSession.end()
        }
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
