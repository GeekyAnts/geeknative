package dev.geeknative.sms

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Telephony
import org.json.JSONArray
import org.json.JSONObject

/**
 * Host plugin for `geeknative_sms`. One `invoke` entry, same JSON envelope as a native module.
 * Opening the composer resolves `unknown`. Android does not report sent or cancelled.
 */
object SmsPlugin {
    fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "is_available" -> ok(SmsIntents.available(context))
            "send_sms" -> send(context, payloadJson)
            else -> err("method_not_found", "Unknown sms method '$method'")
        }
    }

    private fun send(context: Context, payloadJson: String): String {
        val request = SmsIntents.parse(payloadJson) ?: return err("invalid_payload", "send_sms payload is not JSON")
        if (request.addresses.isEmpty() || request.addresses.any { it.isEmpty() }) {
            return err("invalid_payload", "send_sms needs at least one address")
        }
        val smsPackage = Telephony.Sms.getDefaultSmsPackage(context)
            ?: return err("unavailable", "SMS is not available")
        val intent = SmsIntents.compose(request).apply {
            setPackage(smsPackage)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            context.startActivity(intent)
            ok(JSONObject().put("result", "unknown"))
        } catch (_: RuntimeException) {
            err("unavailable", "SMS is not available")
        }
    }
}

internal data class SmsAttachment(val uri: String, val mimeType: String, val filename: String)

internal data class SmsRequest(
    val addresses: List<String>,
    val message: String,
    val attachments: List<SmsAttachment>,
)

internal object SmsIntents {
    fun available(context: Context): Boolean {
        return context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
    }

    fun parse(payloadJson: String): SmsRequest? {
        val objectJson = try {
            JSONObject(payloadJson)
        } catch (_: Exception) {
            return null
        }
        if (!objectJson.has("addresses")) return null
        val addressesJson = objectJson.optJSONArray("addresses") ?: return null
        val addresses = (0 until addressesJson.length()).map { index -> addressesJson.optString(index) }
        val message = if (objectJson.has("message") && !objectJson.isNull("message")) objectJson.optString("message") else ""
        val attachments = mutableListOf<SmsAttachment>()
        val rows = objectJson.optJSONArray("attachments") ?: JSONArray()
        for (index in 0 until rows.length()) {
            val row = rows.optJSONObject(index) ?: return null
            val uri = row.optString("uri")
            val mimeType = row.optString("mime_type")
            val filename = row.optString("filename")
            if (uri.isEmpty() || mimeType.isEmpty() || filename.isEmpty()) return null
            attachments += SmsAttachment(uri, mimeType, filename)
        }
        return SmsRequest(addresses, message, attachments)
    }

    /** Android sends the first attachment. A message without one uses `smsto:`. */
    fun compose(request: SmsRequest): Intent {
        val attachment = request.attachments.firstOrNull()
        val intent = if (attachment != null) {
            Intent(Intent.ACTION_SEND).apply {
                type = attachment.mimeType
                putExtra(Intent.EXTRA_STREAM, Uri.parse(attachment.uri))
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } else {
            Intent(Intent.ACTION_SENDTO).apply {
                data = Uri.parse("smsto:" + request.addresses.joinToString(";"))
            }
        }
        intent.putExtra("address", request.addresses.joinToString(";"))
        intent.putExtra("sms_body", request.message)
        intent.putExtra("exit_on_sent", true)
        intent.putExtra("compose_mode", true)
        return intent
    }
}

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
