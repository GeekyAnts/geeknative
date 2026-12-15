package dev.geeknative.camera

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore

/**
 * Hands [MediaStore.ACTION_IMAGE_CAPTURE] to the device camera and reads the full JPEG it writes.
 * A still returned in the result intent is only a thumbnail, so the photo goes to [MediaStore.EXTRA_OUTPUT].
 */
class CameraCaptureActivity : Activity() {
    private var requestId: Long = 0
    private var launched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val request = CameraSession.current()
        if (request == null) {
            finish()
            return
        }
        requestId = request.id
        // A recreated activity is still waiting on the camera that the previous instance opened.
        if (savedInstanceState != null) launched = true
    }

    override fun onResume() {
        super.onResume()
        if (launched) return
        val request = CameraSession.current()?.takeIf { it.id == requestId } ?: run {
            finish()
            return
        }
        launched = true
        launch(request)
    }

    private fun launch(request: CameraRequest) {
        val uri = CameraFileProvider.uri(this, request.file)
        val action = if (request.video) MediaStore.ACTION_VIDEO_CAPTURE else MediaStore.ACTION_IMAGE_CAPTURE
        val capture = Intent(action).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            clipData = ClipData.newUri(contentResolver, if (request.video) "video" else "photo", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            putExtra("android.intent.extra.USE_FRONT_CAMERA", request.front)
            putExtra("android.intent.extras.CAMERA_FACING", if (request.front) 1 else 0)
            putExtra("android.intent.extras.LENS_FACING_FRONT", if (request.front) 1 else 0)
            if (request.video) {
                putExtra(MediaStore.EXTRA_VIDEO_QUALITY, if (request.quality == "low") 0 else 1)
                if (request.maxDurationSeconds > 0) {
                    putExtra(MediaStore.EXTRA_DURATION_LIMIT, request.maxDurationSeconds)
                }
            }
        }
        grantToCameraApps(capture, uri)
        if (capture.resolveActivity(packageManager) == null) {
            request.fail(CameraFailure("camera_unavailable", "No camera app is available"))
            finish()
            return
        }
        @Suppress("DEPRECATION")
        startActivityForResult(capture, REQUEST_CAPTURE)
    }

    private fun grantToCameraApps(capture: Intent, uri: Uri) {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        val matches = packageManager.queryIntentActivities(capture, PackageManager.MATCH_DEFAULT_ONLY)
        for (info in matches) {
            grantUriPermission(info.activityInfo.packageName, uri, flags)
        }
    }

    internal fun deliverCaptureResult(resultCode: Int) {
        @Suppress("DEPRECATION")
        onActivityResult(REQUEST_CAPTURE, resultCode, null)
    }

    @Deprecated("Activity Result contracts need an AndroidX dependency this package does not take.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_CAPTURE) return
        val request = CameraSession.current()?.takeIf { it.id == requestId }
        val file = request?.file
        if (request == null) {
            finish()
            return
        }
        if (request.video && file != null && file.exists() && file.length() > 0L) {
            request.succeedKept(file)
        } else if (file != null && file.exists() && file.length() > 0L) {
            val bytes = runCatching { file.readBytes() }.getOrNull()
            file.delete()
            if (bytes != null && bytes.isNotEmpty()) {
                request.succeed(bytes)
            } else {
                request.fail(CameraFailure("camera_unavailable", "The camera returned no photo"))
            }
        } else if (resultCode == RESULT_CANCELED) {
            file?.delete()
            request.fail(CameraFailure("cancelled", "The camera was dismissed"))
        } else {
            file?.delete()
            request.fail(CameraFailure("camera_unavailable", "The camera returned no photo"))
        }
        finish()
    }

    private companion object {
        const val REQUEST_CAPTURE = 1
    }
}
