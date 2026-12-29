package dev.geeknative.imagepicker

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.test.core.app.ApplicationProvider
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.coroutines.Continuation
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.EmptyCoroutineContext
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ImagePickerHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @After
    fun clearSession() {
        ImagePickerSession.current()?.finish(PickerOutcome.Canceled)
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(ImagePickerPlugin.invoke(context, "crop", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("crop"))
    }

    @Test
    fun permissionReportsCameraAndLibraryGrants() = runBlocking {
        val camera = JSONObject(ImagePickerPlugin.invoke(context, "get_camera_permission", "{}"))
        assertEquals("denied", camera.getString("data"))
        val library = JSONObject(ImagePickerPlugin.invoke(context, "get_media_library_permission", "{}"))
        assertEquals("denied", library.getString("data"))

        shadowOf(context).grantPermissions(Manifest.permission.CAMERA, Manifest.permission.READ_MEDIA_IMAGES)
        val grantedCamera = JSONObject(ImagePickerPlugin.invoke(context, "request_camera_permission", "{}"))
        assertEquals("granted", grantedCamera.getString("data"))
        val grantedLibrary = JSONObject(ImagePickerPlugin.invoke(context, "request_media_library_permission", "{}"))
        assertEquals("granted", grantedLibrary.getString("data"))
    }

    @Test
    fun multipleSelectionIgnoresEditing() {
        val both = parseOptions("""{"allows_editing":true,"allows_multiple":true}""")!!
        assertTrue(both.allowsMultiple)
        assertFalse(both.editingApplies)
        val single = parseOptions("""{"allows_editing":true,"allows_multiple":false}""")!!
        assertTrue(single.editingApplies)
    }

    @Test
    fun theLibraryIntentIsTheSystemPhotoPicker() {
        val options = parseOptions("""{"media_types":"images","allows_multiple":false}""")!!
        val intent = PickerIntents.library(context, options)
        assertEquals(MediaStore.ACTION_PICK_IMAGES, intent.action)
        assertEquals("image/*", intent.type)

        val videos = parseOptions("""{"media_types":"videos","allows_multiple":true,"selection_limit":3}""")!!
        val multiple = PickerIntents.library(context, videos)
        assertEquals(MediaStore.ACTION_PICK_IMAGES, multiple.action)
        assertEquals("video/*", multiple.type)
    }

    @Test
    fun launchCameraWithoutACameraAppIsUnavailable() = runBlocking {
        shadowOf(context).grantPermissions(Manifest.permission.CAMERA)
        val body = JSONObject(ImagePickerPlugin.invoke(context, "launch_camera", """{"camera_facing":"front"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
        assertEquals("No camera app is available", body.getString("message"))
    }

    @Test
    fun launchCameraWithoutPermissionIsDenied() = runBlocking {
        val body = JSONObject(ImagePickerPlugin.invoke(context, "launch_camera", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("permission_denied", body.getString("code"))
    }

    @Test
    fun aJpegAssetKeepsItsSizeAndOmitsBase64UntilAsked() {
        val file = File(context.cacheDir, "geeknative-image-picker/shot.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(jpeg(width = 4, height = 2))
        }
        val plain = ImagePickerPlugin.assetFromFile(file, parseOptions("{}")!!)
        assertEquals(4, plain.getInt("width"))
        assertEquals(2, plain.getInt("height"))
        assertEquals("image/jpeg", plain.getString("mime_type"))
        assertEquals("image", plain.getString("kind"))
        assertEquals("shot.jpg", plain.getString("file_name"))
        assertTrue(plain.isNull("base64"))

        val encoded = ImagePickerPlugin.assetFromFile(file, parseOptions("""{"include_base64":true}""")!!)
        assertFalse(encoded.isNull("base64"))
        assertTrue(encoded.getString("base64").isNotEmpty())
    }

    @Test
    fun theFileProviderServesOnlyItsOwnCacheFile() {
        val file = File(context.cacheDir, "geeknative-image-picker/shot.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(jpeg(width = 2, height = 2))
        }
        val uri = ImagePickerFileProvider.uri(context, file)
        val provider = Robolectric.buildContentProvider(ImagePickerFileProvider::class.java)
            .create(uri.authority)
            .get()
        assertEquals("image/jpeg", provider.getType(uri))
        provider.openFile(uri, "r").use { descriptor ->
            assertTrue(descriptor.statSize > 0)
        }
        val outside = Uri.parse("content://${uri.authority}/cache/..")
        assertNull(provider.query(outside, null, null, null, null))
    }

    @Test
    fun dismissingTheCameraIsCanceled() {
        val file = File(context.cacheDir, "geeknative-image-picker/empty.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(ByteArray(0))
        }
        val box = Box()
        ImagePickerSession.begin(
            camera = true,
            front = true,
            allowsMultiple = false,
            selectionLimit = 0,
            mediaTypes = "images",
            file = file,
            libraryIntent = null,
            continuation = box,
        )
        val activity = Robolectric.buildActivity(ImagePickerActivity::class.java)
            .create(Bundle())
            .start()
            .resume()
            .get()
        activity.deliverCameraResult(Activity.RESULT_CANCELED)
        assertTrue(box.result is PickerOutcome.Canceled)
        assertTrue(activity.isFinishing)
    }

    @Test
    fun theCaptureActivityReturnsTheCameraFile() {
        val file = File(context.cacheDir, "geeknative-image-picker/shot.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(jpeg(width = 3, height = 5))
        }
        val box = Box()
        ImagePickerSession.begin(
            camera = true,
            front = false,
            allowsMultiple = false,
            selectionLimit = 0,
            mediaTypes = "images",
            file = file,
            libraryIntent = null,
            continuation = box,
        )
        val activity = Robolectric.buildActivity(ImagePickerActivity::class.java)
            .create(Bundle())
            .start()
            .resume()
            .get()
        activity.deliverCameraResult(Activity.RESULT_OK)
        val delivered = box.result as PickerOutcome.CameraFile
        assertEquals(file, delivered.file)
        assertTrue(activity.isFinishing)
    }

    @Test
    fun aLibraryResultCopiesThePickerFileBeforeTheActivityFinishes() {
        val source = File(context.cacheDir, "picked-source.jpg").apply {
            writeBytes(jpeg(width = 3, height = 2))
        }
        val request = PickVisualMediaRequest.Builder()
            .setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly)
            .build()
        val launched = ActivityResultContracts.PickVisualMedia().createIntent(context, request)
        launched.data = Uri.fromFile(source)
        val box = Box()
        ImagePickerSession.begin(
            camera = false,
            front = false,
            allowsMultiple = false,
            selectionLimit = 0,
            mediaTypes = "images",
            file = null,
            libraryIntent = launched,
            continuation = box,
        )
        val activity = Robolectric.buildActivity(ImagePickerActivity::class.java)
            .create(Bundle())
            .start()
            .resume()
            .get()
        activity.deliverLibraryResult(Activity.RESULT_OK, launched)
        val delivered = box.result as PickerOutcome.Library
        assertEquals(1, delivered.uris.size)
        assertEquals("file", delivered.uris.single().scheme)
        val copied = File(delivered.uris.single().path!!)
        assertTrue(copied.exists())
        assertTrue(copied.length() > 0L)
        assertTrue(activity.isFinishing)
    }

    @Test
    fun aLibraryResultThatCannotBeReadIsAFailure() {
        val request = PickVisualMediaRequest.Builder()
            .setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly)
            .build()
        val launched = ActivityResultContracts.PickVisualMedia().createIntent(context, request)
        launched.data = Uri.parse("content://media/picker/0/com.android.providers.media.photopicker/media/29")
        val box = Box()
        ImagePickerSession.begin(
            camera = false,
            front = false,
            allowsMultiple = false,
            selectionLimit = 0,
            mediaTypes = "images",
            file = null,
            libraryIntent = launched,
            continuation = box,
        )
        val activity = Robolectric.buildActivity(ImagePickerActivity::class.java)
            .create(Bundle())
            .start()
            .resume()
            .get()
        activity.deliverLibraryResult(Activity.RESULT_OK, launched)
        val delivered = box.result as PickerOutcome.Failed
        assertTrue(delivered.message.contains("could not be read"))
    }

    @Test
    fun thePickerActivityFinishesWhenNothingIsWaiting() {
        val activity = Robolectric.buildActivity(ImagePickerActivity::class.java).create().get()
        assertTrue(activity.isFinishing)
    }

    private fun jpeg(width: Int, height: Int): ByteArray {
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val encoded = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 95, encoded)
        bitmap.recycle()
        return encoded.toByteArray()
    }
}

private class Box : Continuation<PickerOutcome> {
    override val context: CoroutineContext = EmptyCoroutineContext
    var result: PickerOutcome? = null

    override fun resumeWith(result: Result<PickerOutcome>) {
        this.result = result.getOrNull()
    }
}
