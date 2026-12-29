package dev.geeknative.imagepicker

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts

/**
 * Hands the system photo picker or the device camera app a request started by [ImagePickerPlugin].
 * The photo picker contract builds the intent. This activity still uses [startActivityForResult]
 * so the library does not need a [androidx.activity.ComponentActivity].
 */
class ImagePickerActivity : Activity() {
    private var requestId: Long = 0
    private var launched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val request = ImagePickerSession.current()
        if (request == null) {
            finish()
            return
        }
        requestId = request.id
        if (savedInstanceState != null) launched = true
    }

    override fun onResume() {
        super.onResume()
        if (launched) return
        val request = ImagePickerSession.current()?.takeIf { it.id == requestId } ?: run {
            finish()
            return
        }
        launched = true
        launch(request)
    }

    private fun launch(request: PickerRequest) {
        if (request.camera) {
            val file = request.file
            if (file == null) {
                request.finish(PickerOutcome.Canceled)
                finish()
                return
            }
            val uri = ImagePickerFileProvider.uri(this, file)
            val capture = PickerIntents.camera(this, uri, request.front)
            grantToCameraApps(capture, uri)
            if (capture.resolveActivity(packageManager) == null) {
                request.finish(PickerOutcome.Canceled)
                finish()
                return
            }
            @Suppress("DEPRECATION")
            startActivityForResult(capture, REQUEST_CAMERA)
            return
        }
        val library = request.libraryIntent
        if (library == null || library.resolveActivity(packageManager) == null) {
            request.finish(PickerOutcome.Canceled)
            finish()
            return
        }
        @Suppress("DEPRECATION")
        startActivityForResult(library, REQUEST_LIBRARY)
    }

    private fun grantToCameraApps(capture: Intent, uri: Uri) {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        val matches = packageManager.queryIntentActivities(capture, PackageManager.MATCH_DEFAULT_ONLY)
        for (info in matches) {
            grantUriPermission(info.activityInfo.packageName, uri, flags)
        }
    }

    internal fun deliverCameraResult(resultCode: Int) {
        @Suppress("DEPRECATION")
        onActivityResult(REQUEST_CAMERA, resultCode, null)
    }

    internal fun deliverLibraryResult(resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        onActivityResult(REQUEST_LIBRARY, resultCode, data)
    }

    @Deprecated("Activity Result registration needs a ComponentActivity this package does not use.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        val request = ImagePickerSession.current()?.takeIf { it.id == requestId }
        if (request == null) {
            finish()
            return
        }
        when (requestCode) {
            REQUEST_CAMERA -> finishCamera(request, resultCode)
            REQUEST_LIBRARY -> finishLibrary(request, resultCode, data)
        }
        finish()
    }

    private fun finishCamera(request: PickerRequest, resultCode: Int) {
        val file = request.file
        if (file != null && file.exists() && file.length() > 0L) {
            request.finish(PickerOutcome.CameraFile(file))
        } else if (resultCode == RESULT_CANCELED) {
            file?.delete()
            request.finish(PickerOutcome.Canceled)
        } else {
            file?.delete()
            request.finish(PickerOutcome.Canceled)
        }
    }

    private fun finishLibrary(request: PickerRequest, resultCode: Int, data: Intent?) {
        if (resultCode != RESULT_OK || data == null) {
            request.finish(PickerOutcome.Canceled)
            return
        }
        val uris = if (request.allowsMultiple && request.selectionLimit != 1) {
            ActivityResultContracts.PickMultipleVisualMedia(pickLimit(request.selectionLimit)).parseResult(resultCode, data)
        } else {
            listOfNotNull(ActivityResultContracts.PickVisualMedia().parseResult(resultCode, data))
        }
        if (uris.isEmpty()) {
            request.finish(PickerOutcome.Canceled)
            return
        }
        // Photo Picker grants are tied to this activity. Copy while the grant is still held.
        val cached = uris.mapNotNull { uri ->
            runCatching { ImagePickerPlugin.copyPickedUri(this, uri) }.getOrNull()
        }
        if (cached.isEmpty()) {
            request.finish(PickerOutcome.Failed("The selected photos could not be read"))
        } else {
            request.finish(PickerOutcome.Library(cached.map { Uri.fromFile(it) }))
        }
    }

    private companion object {
        const val REQUEST_CAMERA = 1
        const val REQUEST_LIBRARY = 2
    }
}
