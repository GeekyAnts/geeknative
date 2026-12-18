package dev.geeknative.documentpicker

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import java.io.File
import java.io.FileOutputStream
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject

/**
 * Host plugin for `geeknative_document_picker`. One `invoke` entry, same JSON envelope as a native module.
 * Opens `ACTION_OPEN_DOCUMENT`. `copy_to_cache` copies each stream into the app cache.
 */
object DocumentPickerPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        if (method != "pick") return err("method_not_found", "Unknown document_picker method '$method'")
        val options = parseOptions(payloadJson) ?: return err("unavailable", "The pick options could not be read")
        val intent = DocumentIntents.open(options)
        if (intent.resolveActivity(context.packageManager) == null) {
            return err("unavailable", "No document picker is available")
        }
        return try {
            when (val outcome = open(context, options, intent)) {
                PickerOutcome.Canceled -> ok(resultJson(canceled = true, JSONArray()))
                is PickerOutcome.Picked -> {
                    val assets = JSONArray()
                    for (uri in outcome.uris) assets.put(assetFrom(context, uri, options.copyToCache))
                    if (assets.length() == 0) ok(resultJson(canceled = true, assets)) else ok(resultJson(canceled = false, assets))
                }
            }
        } catch (error: Exception) {
            err("unavailable", error.message ?: "The picker could not open")
        }
    }

    private suspend fun open(context: Context, options: DocumentPickOptions, intent: Intent): PickerOutcome {
        return suspendCancellableCoroutine { continuation ->
            val request = DocumentPickerSession.begin(options, intent, continuation)
            continuation.invokeOnCancellation { DocumentPickerSession.abandon(request.id) }
            val start = {
                try {
                    val activity = context as? Activity
                    val launch = Intent(context, DocumentPickerActivity::class.java)
                    if (activity == null) launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    (activity ?: context.applicationContext).startActivity(launch)
                } catch (error: Exception) {
                    request.finish(PickerOutcome.Canceled)
                }
            }
            if (Looper.myLooper() == Looper.getMainLooper()) start() else Handler(Looper.getMainLooper()).post(start)
        }
    }

    private fun assetFrom(context: Context, uri: Uri, copyToCache: Boolean): JSONObject {
        val name = displayName(context, uri)
        val size = displaySize(context, uri)
        val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
        val stored = if (copyToCache) copyToCache(context, uri, name) else uri
        return JSONObject()
            .put("uri", stored.toString())
            .put("name", name)
            .put("mime_type", mime)
            .put("size", size ?: JSONObject.NULL)
    }

    private fun displayName(context: Context, uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) return cursor.getString(index)
            }
        }
        return uri.lastPathSegment ?: "file"
    }

    private fun displaySize(context: Context, uri: Uri): Long? {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (index >= 0 && !cursor.isNull(index)) return cursor.getLong(index)
            }
        }
        return null
    }

    private fun copyToCache(context: Context, uri: Uri, name: String): Uri {
        val dir = File(context.cacheDir, "geeknative-document-picker").apply { mkdirs() }
        val safe = name.replace(Regex("[^A-Za-z0-9._-]"), "_").ifEmpty { "file" }
        val dest = File(dir, "${System.currentTimeMillis()}-$safe")
        val stream = context.contentResolver.openInputStream(uri) ?: return uri
        stream.use { input -> FileOutputStream(dest).use { input.copyTo(it) } }
        return Uri.fromFile(dest)
    }

    private fun resultJson(canceled: Boolean, assets: JSONArray): JSONObject =
        JSONObject().put("canceled", canceled).put("assets", assets)

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

internal data class DocumentPickOptions(
    val types: List<String>,
    val multiple: Boolean,
    val copyToCache: Boolean,
)

internal fun parseOptions(payloadJson: String): DocumentPickOptions? {
    val body = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
    val raw = body.optJSONArray("types")
    val types = buildList {
        if (raw != null) {
            for (index in 0 until raw.length()) {
                val type = raw.optString(index)
                if (type.isNotEmpty()) add(type)
            }
        }
    }
    return DocumentPickOptions(
        types = types,
        multiple = body.optBoolean("multiple", false),
        copyToCache = if (body.has("copy_to_cache")) body.optBoolean("copy_to_cache") else true,
    )
}

internal object DocumentIntents {
    fun open(options: DocumentPickOptions): Intent {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        if (options.multiple) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        val mime = options.types.filter { it.contains("/") }
        when {
            mime.isEmpty() -> intent.type = "*/*"
            mime.size == 1 -> intent.type = mime[0]
            else -> {
                intent.type = "*/*"
                intent.putExtra(Intent.EXTRA_MIME_TYPES, mime.toTypedArray())
            }
        }
        return intent
    }

    fun urisFrom(data: Intent?): List<Uri> {
        if (data == null) return emptyList()
        val clip: ClipData? = data.clipData
        if (clip != null && clip.itemCount > 0) {
            return buildList {
                for (index in 0 until clip.itemCount) {
                    clip.getItemAt(index).uri?.let { add(it) }
                }
            }
        }
        return listOfNotNull(data.data)
    }
}
