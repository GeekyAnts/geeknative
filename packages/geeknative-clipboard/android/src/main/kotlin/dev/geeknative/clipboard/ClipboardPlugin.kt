package dev.geeknative.clipboard

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.text.Html
import android.util.Base64
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.coroutines.resume

/**
 * Host plugin for `geeknative_clipboard`. One `invoke` entry, same JSON envelope as a native module.
 */
object ClipboardPlugin {
    private val events = mutableListOf<List<String>>()
    private var listening = false

    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return onMain {
            when (method) {
                "get_string" -> getString(context, payloadJson)
                "set_string" -> setString(context, payloadJson)
                "has_string" -> hasString(context, payloadJson)
                "get_image" -> getImage(context, payloadJson)
                "set_image" -> setImage(context, payloadJson)
                "has_image" -> hasImage(context, payloadJson)
                "get_url" -> unavailableUrl(payloadJson)
                "set_url" -> setUrl(payloadJson)
                "has_url" -> unavailableUrl(payloadJson)
                "take_clipboard_events" -> takeEvents(context, payloadJson)
                else -> err("method_not_found", "Unknown clipboard method '$method'")
            }
        }
    }

    private fun getString(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val format = payload.optString("preferred_format", "plain_text")
        if (format != "plain_text" && format != "html") {
            return err("invalid_argument", "preferred_format must be plain_text or html")
        }
        val manager = clipboard(context) ?: return unavailable()
        val item = manager.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0) ?: return ok("")
        if (format == "html") {
            val html = item.htmlText
            if (!html.isNullOrEmpty()) return ok(html)
            return ok(item.text?.toString() ?: "")
        }
        val text = item.text
        if (text.isNullOrEmpty() && !item.htmlText.isNullOrEmpty()) return ok(plainFromHtml(item.htmlText))
        return ok(item.coerceToText(context).toString())
    }

    private fun setString(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        if (!payload.has("text")) return err("invalid_argument", "text must be a string")
        val text = payload.opt("text")
        if (text !is String) return err("invalid_argument", "text must be a string")
        val format = payload.optString("input_format", "plain_text")
        if (format != "plain_text" && format != "html") {
            return err("invalid_argument", "input_format must be plain_text or html")
        }
        val manager = clipboard(context) ?: return unavailable()
        val clip = if (format == "html") {
            ClipData.newHtmlText(null, plainFromHtml(text), text)
        } else {
            ClipData.newPlainText(null, text)
        }
        markSensitive(clip, payload.optBoolean("is_sensitive", false))
        setClip(manager, clip)
        return ok(true)
    }

    private fun hasString(context: Context, payloadJson: String): String {
        if (parse(payloadJson) == null) return badPayload()
        val manager = clipboard(context) ?: return unavailable()
        return ok(hasText(manager.primaryClipDescription))
    }

    private fun getImage(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val format = payload.optString("format", "")
        if (format != "png" && format != "jpeg") {
            return err("invalid_argument", "image format must be png or jpeg")
        }
        val quality = qualityOf(payload) ?: return err("invalid_argument", "jpeg_quality must be between 0 and 1")
        val manager = clipboard(context) ?: return unavailable()
        val description = manager.primaryClipDescription
        if (description?.hasMimeType("image/*") != true) return ok(null)
        val uri = manager.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri ?: return ok(null)
        val bytes = try {
            readBytes(context, uri)
        } catch (_: SecurityException) {
            return err("permission_denied", "User denied permission to access clipboard")
        } ?: return err("copy_failure", "Failed to paste from clipboard: image is unreadable")
        val sourceMime = sniff(bytes)
            ?: return err("copy_failure", "Failed to paste from clipboard: image is not a png or jpeg")
        val wanted = if (format == "jpeg") "image/jpeg" else "image/png"
        val keepOriginal = sourceMime == wanted && (format != "jpeg" || quality == 1.0)
        val output = if (keepOriginal) {
            bytes
        } else {
            transcode(bytes, format, quality)
                ?: return err("copy_failure", "Failed to paste from clipboard: could not convert the image")
        }
        val size = imageSize(output, wanted)
            ?: return err("copy_failure", "Failed to paste from clipboard: image size is unreadable")
        val encoded = Base64.encodeToString(output, Base64.NO_WRAP)
        val body = JSONObject()
            .put("data", "data:$wanted;base64,$encoded")
            .put("size", JSONObject().put("width", size.first).put("height", size.second))
        return ok(body)
    }

    private fun setImage(context: Context, payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val base64 = if (payload.has("base64")) payload.opt("base64") as? String else null
        if (base64.isNullOrEmpty()) return err("invalid_argument", "image base64 must not be empty")
        val bytes = try {
            Base64.decode(base64, Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            return err("copy_failure", "Failed to copy to clipboard: image base64 is not valid")
        }
        val mime = sniff(bytes) ?: return err("copy_failure", "Failed to copy to clipboard: image is not a png or jpeg")
        val manager = clipboard(context) ?: return unavailable()
        val extension = if (mime == "image/png") "png" else "jpg"
        val dir = File(context.cacheDir, "geeknative-clipboard")
        dir.mkdirs()
        val file = File(dir, "clipboard-image.$extension")
        file.writeBytes(bytes)
        val uri = ClipboardFileProvider.uri(context, file)
        val clip = ClipData("image", arrayOf(mime), ClipData.Item(uri))
        markSensitive(clip, payload.optBoolean("is_sensitive", false))
        setClip(manager, clip)
        return ok(null)
    }

    private fun hasImage(context: Context, payloadJson: String): String {
        if (parse(payloadJson) == null) return badPayload()
        val manager = clipboard(context) ?: return unavailable()
        return ok(manager.primaryClipDescription?.hasMimeType("image/*") == true)
    }

    private fun setUrl(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val url = if (payload.has("url")) payload.opt("url") as? String else null
        if (url == null || !absoluteUrl(url)) return err("invalid_argument", "url must be an absolute URL")
        return err("unavailable", "This platform clipboard has no URL type")
    }

    private fun unavailableUrl(payloadJson: String): String {
        if (parse(payloadJson) == null) return badPayload()
        return err("unavailable", "This platform clipboard has no URL type")
    }

    private fun takeEvents(context: Context, payloadJson: String): String {
        if (parse(payloadJson) == null) return badPayload()
        ensureListening(context)
        val array = JSONArray()
        synchronized(events) {
            for (types in events) {
                val typeArray = JSONArray()
                for (type in types) typeArray.put(type)
                array.put(JSONObject().put("content_types", typeArray))
            }
            events.clear()
        }
        return ok(array)
    }

    private fun setClip(manager: ClipboardManager, clip: ClipData) {
        val before = synchronized(events) { events.size }
        manager.setPrimaryClip(clip)
        val after = synchronized(events) { events.size }
        if (after == before) record(manager.primaryClipDescription)
    }

    private fun ensureListening(context: Context) {
        if (listening) return
        val manager = clipboard(context) ?: return
        manager.addPrimaryClipChangedListener {
            record(manager.primaryClipDescription)
        }
        listening = true
    }

    private fun record(description: ClipDescription?) {
        if (description == null) return
        synchronized(events) { events.add(contentTypes(description)) }
    }

    private fun contentTypes(description: ClipDescription): List<String> {
        val types = mutableListOf<String>()
        val plain = description.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN)
        val html = description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML)
        if (plain || html) types.add("plain_text")
        if (html) types.add("html")
        if (description.hasMimeType("image/*")) types.add("image")
        return types
    }

    private fun hasText(description: ClipDescription?): Boolean {
        if (description == null) return false
        return description.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) ||
            description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML)
    }

    private fun markSensitive(clip: ClipData, sensitive: Boolean) {
        if (!sensitive || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val extras = PersistableBundle()
        extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
        clip.description.extras = extras
    }

    private fun readBytes(context: Context, uri: Uri): ByteArray? {
        if (uri.authority == ClipboardFileProvider.authority(context)) {
            val file = ClipboardFileProvider.fileFor(context, uri) ?: return null
            if (!file.exists()) return null
            return file.readBytes()
        }
        return context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
    }

    private fun transcode(bytes: ByteArray, format: String, quality: Double): ByteArray? {
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return null
        val compress = if (format == "jpeg") Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.PNG
        val percent = if (format == "jpeg") (quality * 100).toInt().coerceIn(0, 100) else 100
        val stream = ByteArrayOutputStream()
        if (!bitmap.compress(compress, percent, stream)) return null
        return stream.toByteArray()
    }

    private fun sniff(bytes: ByteArray): String? {
        if (bytes.size >= 8 &&
            bytes[0] == 0x89.toByte() &&
            bytes[1] == 0x50.toByte() &&
            bytes[2] == 0x4E.toByte() &&
            bytes[3] == 0x47.toByte()
        ) {
            return "image/png"
        }
        if (bytes.size >= 3 && bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() && bytes[2] == 0xFF.toByte()) {
            return "image/jpeg"
        }
        return null
    }

    private fun imageSize(bytes: ByteArray, mime: String): Pair<Int, Int>? {
        if (mime == "image/png") return pngSize(bytes)
        if (mime == "image/jpeg") return jpegSize(bytes)
        return null
    }

    private fun pngSize(bytes: ByteArray): Pair<Int, Int>? {
        if (bytes.size < 24) return null
        val width = intAt(bytes, 16)
        val height = intAt(bytes, 20)
        if (width <= 0 || height <= 0) return null
        return width to height
    }

    private fun jpegSize(bytes: ByteArray): Pair<Int, Int>? {
        var offset = 2
        while (offset + 9 < bytes.size) {
            if (bytes[offset] != 0xFF.toByte()) return null
            val marker = bytes[offset + 1].toInt() and 0xff
            if (marker == 0xc0 || marker == 0xc1 || marker == 0xc2) {
                val height = shortAt(bytes, offset + 5)
                val width = shortAt(bytes, offset + 7)
                if (width <= 0 || height <= 0) return null
                return width to height
            }
            if (marker == 0xd8 || marker == 0x01 || marker in 0xd0..0xd9) {
                offset += 2
                continue
            }
            val length = shortAt(bytes, offset + 2)
            if (length < 2) return null
            offset += 2 + length
        }
        return null
    }

    private fun intAt(bytes: ByteArray, offset: Int): Int {
        return ((bytes[offset].toInt() and 0xff) shl 24) or
            ((bytes[offset + 1].toInt() and 0xff) shl 16) or
            ((bytes[offset + 2].toInt() and 0xff) shl 8) or
            (bytes[offset + 3].toInt() and 0xff)
    }

    private fun shortAt(bytes: ByteArray, offset: Int): Int {
        return ((bytes[offset].toInt() and 0xff) shl 8) or (bytes[offset + 1].toInt() and 0xff)
    }

    private fun plainFromHtml(html: String): String {
        val spanned = Html.fromHtml(html, Html.FROM_HTML_MODE_LEGACY)
        return spanned.toString().trim()
    }

    private fun qualityOf(payload: JSONObject): Double? {
        if (!payload.has("jpeg_quality") || payload.isNull("jpeg_quality")) return 1.0
        val value = payload.optDouble("jpeg_quality", Double.NaN)
        if (!value.isFinite() || value < 0.0 || value > 1.0) return null
        return value
    }

    private fun absoluteUrl(value: String): Boolean {
        val separator = value.indexOf("://")
        if (separator <= 0) return false
        val scheme = value.substring(0, separator)
        if (!scheme[0].isLetter()) return false
        if (!scheme.all { it.isLetterOrDigit() || it == '+' || it == '.' || it == '-' }) return false
        return value.length > separator + 3
    }

    private fun clipboard(context: Context): ClipboardManager? {
        return context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
    }

    private fun parse(payloadJson: String): JSONObject? {
        val trimmed = payloadJson.trim()
        if (trimmed.isEmpty()) return JSONObject()
        return runCatching { JSONObject(trimmed) }.getOrNull()
    }

    private suspend fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        return suspendCancellableCoroutine { continuation ->
            Handler(Looper.getMainLooper()).post {
                if (continuation.isActive) continuation.resume(block())
            }
        }
    }

    private fun unavailable(): String = err("unavailable", "The clipboard is not available")

    private fun badPayload(): String = err("invalid_argument", "clipboard payload is not JSON")

    private fun ok(data: Any?): String =
        JSONObject().put("ok", true).put("data", data ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
