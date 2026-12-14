package dev.geeknative.sharing

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File
import java.net.URLConnection
import org.json.JSONObject

internal data class SharePayload(
    val url: String,
    val mimeType: String?,
    val dialogTitle: String?,
)

internal sealed class LocalFile {
    data class Ok(val file: File) : LocalFile()
    data class Rejected(val code: String, val message: String) : LocalFile()
}

internal object SharingIntents {
    fun parse(payloadJson: String): SharePayload? {
        val objectJson = try {
            JSONObject(payloadJson)
        } catch (_: Exception) {
            return null
        }
        if (!objectJson.has("url") || objectJson.isNull("url")) return SharePayload("", null, null)
        val url = objectJson.optString("url")
        val mimeType = optionalString(objectJson, "mime_type")
        val dialogTitle = optionalString(objectJson, "dialog_title")
        return SharePayload(url, mimeType, dialogTitle)
    }

    fun localFile(url: String): LocalFile {
        if (url.isEmpty()) return LocalFile.Rejected("invalid_payload", "share needs a url")
        val uri = Uri.parse(url)
        val scheme = uri.scheme
        if (scheme != "file") {
            return LocalFile.Rejected(
                "invalid_payload",
                "Only local file URLs are supported (expected scheme to be 'file', got '${scheme ?: ""}').",
            )
        }
        val path = uri.path
        if (path.isNullOrEmpty()) {
            return LocalFile.Rejected("invalid_payload", "Path component of the URL to share cannot be null.")
        }
        val file = File(path)
        if (!file.isFile || !file.canRead()) {
            return LocalFile.Rejected("permission_denied", "Not allowed to read file under given URL.")
        }
        return LocalFile.Ok(file)
    }

    fun mimeType(file: File, declared: String?): String {
        val given = declared?.takeIf { it.isNotEmpty() }
        return given ?: URLConnection.guessContentTypeFromName(file.name) ?: "*/*"
    }

    fun chooser(contentUri: Uri, mimeType: String, dialogTitle: String?): Intent {
        val send = Intent(Intent.ACTION_SEND).apply {
            putExtra(Intent.EXTRA_STREAM, contentUri)
            setTypeAndNormalize(mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return Intent.createChooser(send, dialogTitle)
    }

    fun launch(context: Context, request: ShareRequest): Intent {
        val uri = FileProvider.getUriForFile(
            context,
            context.packageName + ".SharingFileProvider",
            request.file,
        )
        val mime = mimeType(request.file, request.mimeType)
        val send = Intent(Intent.ACTION_SEND).apply {
            putExtra(Intent.EXTRA_STREAM, uri)
            setTypeAndNormalize(mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val matches = context.packageManager.queryIntentActivities(send, PackageManager.MATCH_DEFAULT_ONLY)
        for (info in matches) {
            context.grantUriPermission(
                info.activityInfo.packageName,
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        }
        return Intent.createChooser(send, request.dialogTitle)
    }

    private fun optionalString(objectJson: JSONObject, key: String): String? {
        if (!objectJson.has(key) || objectJson.isNull(key)) return null
        return objectJson.optString(key)
    }
}
