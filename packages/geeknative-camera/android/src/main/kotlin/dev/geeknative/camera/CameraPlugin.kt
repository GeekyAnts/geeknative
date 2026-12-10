package dev.geeknative.camera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Base64
import android.util.Size
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * Host plugin for `geeknative_camera`. One `invoke` entry, same JSON envelope as a native module.
 */
object CameraPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "request_permission" -> ok(permission(context))
            "get_permission" -> ok(permission(context))
            "capture_photo" -> capture(context, payloadJson)
            else -> err("method_not_found", "Unknown camera method '$method'")
        }
    }

    private fun permission(context: Context): String {
        val granted = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        return if (granted) "granted" else "denied"
    }

    private suspend fun capture(context: Context, payloadJson: String): String {
        if (permission(context) != "granted") return err("permission_denied", "camera permission was denied")
        val manager = context.getSystemService(CameraManager::class.java)
        val front = payloadJson.contains("\"front\"")
        val cameraId = pickCamera(manager, front) ?: return err("camera_unavailable", "No camera is available")
        return try {
            ok(takeJpeg(manager, cameraId))
        } catch (error: Exception) {
            err("camera_unavailable", error.message ?: "Could not capture a photo")
        }
    }

    private fun pickCamera(manager: CameraManager, front: Boolean): String? {
        val wanted = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
        val ids = manager.cameraIdList
        return ids.firstOrNull { id ->
            manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == wanted
        } ?: ids.firstOrNull()
    }

    private suspend fun takeJpeg(manager: CameraManager, cameraId: String): JSONObject {
        val map = manager.getCameraCharacteristics(cameraId).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
        val size = map?.getOutputSizes(ImageFormat.JPEG)?.minByOrNull { it.width.toLong() * it.height } ?: Size(640, 480)
        val reader = ImageReader.newInstance(size.width, size.height, ImageFormat.JPEG, 1)
        val thread = HandlerThread("geeknative-camera").also { it.start() }
        val handler = Handler(thread.looper)
        try {
            val device = open(manager, cameraId, handler)
            try {
                val session = session(device, reader, handler)
                try {
                    val jpeg = suspendCancellableCoroutine { continuation ->
                        reader.setOnImageAvailableListener({ imageReader ->
                            val image = imageReader.acquireLatestImage() ?: return@setOnImageAvailableListener
                            val buffer = image.planes[0].buffer
                            val bytes = ByteArray(buffer.remaining())
                            buffer.get(bytes)
                            image.close()
                            if (continuation.isActive) continuation.resume(bytes)
                        }, handler)
                        val request = device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
                            addTarget(reader.surface)
                            set(android.hardware.camera2.CaptureRequest.JPEG_ORIENTATION, 0)
                        }.build()
                        session.capture(request, null, handler)
                    }
                    return JSONObject()
                        .put("mime_type", "image/jpeg")
                        .put("width", size.width)
                        .put("height", size.height)
                        .put("base64", Base64.encodeToString(jpeg, Base64.NO_WRAP))
                } finally {
                    session.close()
                }
            } finally {
                device.close()
            }
        } finally {
            reader.close()
            thread.quitSafely()
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun open(manager: CameraManager, cameraId: String, handler: Handler): CameraDevice =
        suspendCancellableCoroutine { continuation ->
            manager.openCamera(cameraId, object : CameraDevice.StateCallback() {
                override fun onOpened(camera: CameraDevice) {
                    if (continuation.isActive) continuation.resume(camera)
                }

                override fun onDisconnected(camera: CameraDevice) {
                    camera.close()
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException("Camera disconnected"))
                }

                override fun onError(camera: CameraDevice, error: Int) {
                    camera.close()
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException("Camera error $error"))
                }
            }, handler)
        }

    private suspend fun session(device: CameraDevice, reader: ImageReader, handler: Handler): CameraCaptureSession =
        suspendCancellableCoroutine { continuation ->
            device.createCaptureSession(listOf(reader.surface), object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(session: CameraCaptureSession) {
                    if (continuation.isActive) continuation.resume(session)
                }

                override fun onConfigureFailed(session: CameraCaptureSession) {
                    if (continuation.isActive) continuation.resumeWithException(IllegalStateException("Could not configure the camera"))
                }
            }, handler)
        }

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
