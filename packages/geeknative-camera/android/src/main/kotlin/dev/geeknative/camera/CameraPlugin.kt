package dev.geeknative.camera

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.os.Handler
import android.os.Looper
import android.util.Base64
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject

/**
 * Host plugin for `geeknative_camera`. One `invoke` entry, same JSON envelope as a native module.
 * `capture_photo` opens the device camera app and returns that app's JPEG.
 */
object CameraPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "request_permission" -> ok(requestPermission(context))
            "get_permission" -> ok(permission(context))
            "capture_photo" -> capture(context, payloadJson)
            else -> err("method_not_found", "Unknown camera method '$method'")
        }
    }

    private fun permission(context: Context): String {
        val granted = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        return if (granted) "granted" else "denied"
    }

    private suspend fun requestPermission(context: Context): String {
        if (permission(context) == "granted") return "granted"
        RuntimePermission.ask(context, arrayOf(Manifest.permission.CAMERA))
        return permission(context)
    }

    private suspend fun capture(context: Context, payloadJson: String): String {
        val front = payloadJson.contains("\"front\"")
        return try {
            ok(takeWithDeviceCamera(context, front))
        } catch (error: CameraFailure) {
            err(error.code, error.message ?: "Could not capture a photo")
        } catch (error: Exception) {
            err("camera_unavailable", error.message ?: "Could not capture a photo")
        }
    }

    private suspend fun takeWithDeviceCamera(context: Context, front: Boolean): JSONObject {
        val app = context.applicationContext
        val intent = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
        if (intent.resolveActivity(app.packageManager) == null) {
            throw CameraFailure("camera_unavailable", "No camera app is available")
        }
        val dir = File(app.cacheDir, "geeknative-camera").apply { mkdirs() }
        val file = File(dir, "shot-${System.currentTimeMillis()}.jpg")
        if (!file.createNewFile()) {
            throw CameraFailure("camera_unavailable", "Could not prepare a photo file")
        }
        val bytes = suspendCancellableCoroutine { continuation ->
            val request = CameraSession.begin(file, front, continuation)
            continuation.invokeOnCancellation {
                CameraSession.abandon(request.id)
                file.delete()
            }
            Handler(Looper.getMainLooper()).post {
                try {
                    app.startActivity(
                        Intent(app, CameraCaptureActivity::class.java)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                } catch (error: Exception) {
                    request.fail(
                        CameraFailure("camera_unavailable", error.message ?: "Could not open the camera"),
                    )
                }
            }
        }
        return photoJson(bytes).also { file.delete() }
    }

    /**
     * The camera app's JPEG is returned as written. It is re-encoded only when the file is stored
     * sideways, so width and height match the upright picture.
     */
    private fun photoJson(bytes: ByteArray): JSONObject {
        val upright = uprightJpeg(bytes)
        return JSONObject()
            .put("mime_type", "image/jpeg")
            .put("width", upright.width)
            .put("height", upright.height)
            .put("base64", Base64.encodeToString(upright.bytes, Base64.NO_WRAP))
    }

    internal fun uprightJpeg(bytes: ByteArray): OrientedJpeg {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val orientation = runCatching {
            ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL,
            )
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
        val degrees = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90
            ExifInterface.ORIENTATION_ROTATE_180 -> 180
            ExifInterface.ORIENTATION_ROTATE_270 -> 270
            else -> 0
        }
        if (degrees == 0 || bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            return OrientedJpeg(bytes, bounds.outWidth.coerceAtLeast(0), bounds.outHeight.coerceAtLeast(0))
        }
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            ?: return OrientedJpeg(bytes, bounds.outWidth, bounds.outHeight)
        val matrix = Matrix().apply { postRotate(degrees.toFloat()) }
        val turned = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
        val encoded = ByteArrayOutputStream()
        val wrote = turned.compress(Bitmap.CompressFormat.JPEG, 95, encoded)
        val width = turned.width
        val height = turned.height
        if (turned != bitmap) turned.recycle()
        bitmap.recycle()
        if (!wrote) return OrientedJpeg(bytes, bounds.outWidth, bounds.outHeight)
        return OrientedJpeg(encoded.toByteArray(), width, height)
    }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

internal class CameraFailure(val code: String, message: String) : Exception(message)

internal class OrientedJpeg(val bytes: ByteArray, val width: Int, val height: Int)
