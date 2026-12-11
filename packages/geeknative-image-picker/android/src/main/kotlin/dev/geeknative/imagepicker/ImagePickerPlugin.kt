package dev.geeknative.imagepicker

import android.Manifest
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONArray
import org.json.JSONObject

/**
 * Host plugin for `geeknative_image_picker`. One `invoke` entry, same JSON envelope as a native module.
 * The library opens the system photo picker. The camera opens the device camera app.
 */
object ImagePickerPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "request_camera_permission" -> ok(requestCameraPermission(context))
            "get_camera_permission" -> ok(cameraPermission(context))
            "request_media_library_permission" -> ok(requestLibraryPermission(context))
            "get_media_library_permission" -> ok(libraryPermission(context))
            "launch_camera" -> launch(context, payloadJson, camera = true)
            "launch_library" -> launch(context, payloadJson, camera = false)
            else -> err("method_not_found", "Unknown image_picker method '$method'")
        }
    }

    internal fun cameraPermission(context: Context): String {
        val granted = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        return if (granted) "granted" else "denied"
    }

    internal fun libraryPermission(context: Context): String {
        val images = held(context, Manifest.permission.READ_MEDIA_IMAGES)
        val video = held(context, Manifest.permission.READ_MEDIA_VIDEO)
        val legacy = held(context, Manifest.permission.READ_EXTERNAL_STORAGE)
        val selected = Build.VERSION.SDK_INT >= 34 && held(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        return if (images || video || legacy || selected) "granted" else "denied"
    }

    private fun held(context: Context, permission: String): Boolean {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
    }

    private suspend fun requestCameraPermission(context: Context): String {
        if (cameraPermission(context) == "granted") return "granted"
        RuntimePermission.ask(context, arrayOf(Manifest.permission.CAMERA))
        return cameraPermission(context)
    }

    private suspend fun requestLibraryPermission(context: Context): String {
        if (libraryPermission(context) == "granted") return "granted"
        val permissions = when {
            Build.VERSION.SDK_INT >= 34 -> arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
            )
            Build.VERSION.SDK_INT >= 33 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES)
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        RuntimePermission.ask(context, permissions)
        return libraryPermission(context)
    }

    private suspend fun launch(context: Context, payloadJson: String, camera: Boolean): String {
        val options = parseOptions(payloadJson) ?: return err("unavailable", "The pick options could not be read")
        if (camera && cameraPermission(context) != "granted") {
            return err("permission_denied", "camera permission was denied")
        }
        return try {
            val outcome = open(context, options, camera)
            when (outcome) {
                PickerOutcome.Canceled -> ok(resultJson(canceled = true, JSONArray()))
                is PickerOutcome.CameraFile -> ok(resultJson(canceled = false, JSONArray().put(assetFromFile(outcome.file, options))))
                is PickerOutcome.Library -> {
                    val assets = JSONArray()
                    for (uri in outcome.uris) {
                        val file = copyToCache(context, uri) ?: continue
                        assets.put(assetFromFile(file, options))
                    }
                    if (assets.length() == 0) ok(resultJson(canceled = true, assets)) else ok(resultJson(canceled = false, assets))
                }
            }
        } catch (error: Exception) {
            err("unavailable", error.message ?: "The picker could not open")
        }
    }

    private suspend fun open(context: Context, options: PickOptions, camera: Boolean): PickerOutcome {
        val app = context.applicationContext
        val libraryIntent = if (camera) null else PickerIntents.library(app, options)
        if (!camera && libraryIntent?.resolveActivity(app.packageManager) == null) {
            throw PickerFailure("No photo picker is available")
        }
        val file = if (camera) {
            val dir = File(app.cacheDir, "geeknative-image-picker").apply { mkdirs() }
            File(dir, "shot-${System.currentTimeMillis()}.jpg").also { created ->
                if (!created.createNewFile()) throw PickerFailure("Could not prepare a photo file")
            }
        } else {
            null
        }
        if (camera) {
            val capture = PickerIntents.camera(app, ImagePickerFileProvider.uri(app, file!!), options.front)
            if (capture.resolveActivity(app.packageManager) == null) {
                file?.delete()
                throw PickerFailure("No camera app is available")
            }
        }
        return suspendCancellableCoroutine { continuation ->
            val request = ImagePickerSession.begin(
                camera = camera,
                front = options.front,
                allowsMultiple = options.allowsMultiple,
                selectionLimit = options.selectionLimit,
                mediaTypes = options.mediaTypes,
                file = file,
                libraryIntent = libraryIntent,
                continuation = continuation,
            )
            continuation.invokeOnCancellation {
                ImagePickerSession.abandon(request.id)
                file?.delete()
            }
            Handler(Looper.getMainLooper()).post {
                try {
                    app.startActivity(
                        Intent(app, ImagePickerActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                } catch (error: Exception) {
                    file?.delete()
                    request.finish(PickerOutcome.Canceled)
                }
            }
        }
    }

    internal fun assetFromFile(file: File, options: PickOptions): JSONObject {
        val mime = mimeFor(file)
        val kind = if (mime.startsWith("video/")) "video" else "image"
        var bytes = file.readBytes()
        var width = 0
        var height = 0
        var stored = file
        if (kind == "image") {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            width = bounds.outWidth.coerceAtLeast(0)
            height = bounds.outHeight.coerceAtLeast(0)
            if (options.quality < 1.0 && width > 0 && height > 0) {
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                if (bitmap != null) {
                    val encoded = ByteArrayOutputStream()
                    val quality = (options.quality * 100).toInt().coerceIn(0, 100)
                    bitmap.compress(Bitmap.CompressFormat.JPEG, quality, encoded)
                    bitmap.recycle()
                    bytes = encoded.toByteArray()
                    val jpeg = File(file.parentFile, "${file.nameWithoutExtension}-q.jpg")
                    FileOutputStream(jpeg).use { it.write(bytes) }
                    stored = jpeg
                }
            }
        }
        return JSONObject()
            .put("uri", Uri.fromFile(stored).toString())
            .put("width", width)
            .put("height", height)
            .put("mime_type", if (options.quality < 1.0 && kind == "image") "image/jpeg" else mime)
            .put("kind", kind)
            .put("file_name", stored.name)
            .put("file_size", bytes.size)
            .put("duration_ms", JSONObject.NULL)
            .put("base64", if (options.includeBase64) Base64.encodeToString(bytes, Base64.NO_WRAP) else JSONObject.NULL)
    }

    private fun copyToCache(context: Context, uri: Uri): File? {
        if (uri.scheme == "file") {
            val source = File(uri.path ?: return null)
            if (!source.exists()) return null
            return source
        }
        val dir = File(context.cacheDir, "geeknative-image-picker").apply { mkdirs() }
        val name = uri.lastPathSegment?.substringAfterLast('/')?.ifBlank { null } ?: "pick-${System.currentTimeMillis()}"
        val dest = File(dir, name)
        val stream = context.contentResolver.openInputStream(uri) ?: return null
        stream.use { input -> FileOutputStream(dest).use { input.copyTo(it) } }
        return dest
    }

    private fun mimeFor(file: File): String = when (file.extension.lowercase()) {
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "mp4" -> "video/mp4"
        "mov" -> "video/quicktime"
        "webm" -> "video/webm"
        else -> "image/jpeg"
    }

    private fun resultJson(canceled: Boolean, assets: JSONArray): JSONObject =
        JSONObject().put("canceled", canceled).put("assets", assets)

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

internal data class PickOptions(
    val mediaTypes: String,
    val allowsMultiple: Boolean,
    val selectionLimit: Int,
    val quality: Double,
    val includeBase64: Boolean,
    val cameraFacing: String,
    val allowsEditing: Boolean,
) {
    val front: Boolean get() = cameraFacing == "front"
    val editingApplies: Boolean get() = allowsEditing && !allowsMultiple
}

internal fun parseOptions(payloadJson: String): PickOptions? {
    val body = runCatching { JSONObject(payloadJson) }.getOrNull() ?: return null
    val quality = body.optDouble("quality", 1.0)
    return PickOptions(
        mediaTypes = body.optString("media_types", "images"),
        allowsMultiple = body.optBoolean("allows_multiple", false),
        selectionLimit = body.optInt("selection_limit", 0),
        quality = if (quality.isFinite()) quality.coerceIn(0.0, 1.0) else 1.0,
        includeBase64 = body.optBoolean("include_base64", false),
        cameraFacing = if (body.optString("camera_facing") == "front") "front" else "back",
        allowsEditing = body.optBoolean("allows_editing", false),
    )
}

internal object PickerIntents {
    fun library(context: Context, options: PickOptions): Intent {
        val mediaType = when (options.mediaTypes) {
            "videos" -> ActivityResultContracts.PickVisualMedia.VideoOnly
            "all" -> ActivityResultContracts.PickVisualMedia.ImageAndVideo
            else -> ActivityResultContracts.PickVisualMedia.ImageOnly
        }
        val request = PickVisualMediaRequest.Builder().setMediaType(mediaType).build()
        val limit = options.selectionLimit
        return if (options.allowsMultiple && limit != 1) {
            ActivityResultContracts.PickMultipleVisualMedia(pickLimit(limit)).createIntent(context, request)
        } else {
            ActivityResultContracts.PickVisualMedia().createIntent(context, request)
        }
    }

    fun camera(context: Context, uri: Uri, front: Boolean): Intent {
        return Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            clipData = ClipData.newUri(context.contentResolver, "photo", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            putExtra("android.intent.extra.USE_FRONT_CAMERA", front)
            putExtra("android.intent.extras.CAMERA_FACING", if (front) 1 else 0)
            putExtra("android.intent.extras.LENS_FACING_FRONT", if (front) 1 else 0)
        }
    }
}

internal fun pickLimit(limit: Int): Int {
    if (limit >= 2) return limit
    return if (Build.VERSION.SDK_INT >= 33) MediaStore.getPickImagesMaxLimit() else 50
}

internal class PickerFailure(message: String) : Exception(message)
