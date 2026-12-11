package dev.geeknative.camera

import android.Manifest
import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.media.ExifInterface
import android.os.Bundle
import androidx.test.core.app.ApplicationProvider
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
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
class CameraHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @After
    fun clearSession() {
        CameraSession.current()?.fail(CameraFailure("cancelled", "test cleanup"))
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(CameraPlugin.invoke(context, "take_video", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("take_video"))
    }

    @Test
    fun permissionReportsWhetherCameraIsGranted() = runBlocking {
        val denied = JSONObject(CameraPlugin.invoke(context, "get_permission", "{}"))
        assertEquals("denied", denied.getString("data"))

        shadowOf(context).grantPermissions(Manifest.permission.CAMERA)
        val granted = JSONObject(CameraPlugin.invoke(context, "request_permission", "{}"))
        assertEquals("granted", granted.getString("data"))
    }

    @Test
    fun captureWithoutACameraAppIsUnavailable() = runBlocking {
        val body = JSONObject(CameraPlugin.invoke(context, "capture_photo", """{"facing":"front"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("camera_unavailable", body.getString("code"))
        assertEquals("No camera app is available", body.getString("message"))
    }

    @Test
    fun anUprightJpegIsReturnedUnchanged() {
        val jpeg = jpeg(width = 4, height = 2)
        val upright = CameraPlugin.uprightJpeg(jpeg)
        assertArrayEquals(jpeg, upright.bytes)
        assertEquals(4, upright.width)
        assertEquals(2, upright.height)
    }

    @Test
    fun aSidewaysJpegIsTurnedAndKeepsItsPixels() {
        val file = File(context.cacheDir, "sideways.jpg")
        file.writeBytes(jpeg(width = 4, height = 2))
        ExifInterface(file.absolutePath).apply {
            setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_ROTATE_90.toString())
            saveAttributes()
        }
        val upright = CameraPlugin.uprightJpeg(file.readBytes())
        assertEquals(2, upright.width)
        assertEquals(4, upright.height)
        assertNotEquals(file.readBytes().contentHashCode(), upright.bytes.contentHashCode())
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeByteArray(upright.bytes, 0, upright.bytes.size, bounds)
        assertEquals(2, bounds.outWidth)
        assertEquals(4, bounds.outHeight)
    }

    @Test
    fun theFileProviderServesOnlyItsOwnCacheJpeg() {
        val file = File(context.cacheDir, "geeknative-camera/shot.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(jpeg(width = 2, height = 2))
        }
        val uri = CameraFileProvider.uri(context, file)
        val provider = Robolectric.buildContentProvider(CameraFileProvider::class.java)
            .create(uri.authority)
            .get()
        assertEquals("image/jpeg", provider.getType(uri))

        val cursor = provider.query(uri, null, null, null, null)!!
        assertTrue(cursor.moveToFirst())
        assertEquals("shot.jpg", cursor.getString(0))
        assertEquals(file.length(), cursor.getLong(1))
        cursor.close()

        provider.openFile(uri, "r").use { descriptor ->
            assertTrue(descriptor.statSize > 0)
        }

        val outside = android.net.Uri.parse("content://${uri.authority}/cache/..")
        assertNull(provider.query(outside, null, null, null, null))
        val otherApp = android.net.Uri.parse("content://other.app/cache/shot.jpg")
        assertNull(provider.query(otherApp, null, null, null, null))
    }

    @Test
    fun aSecondCaptureReplacesTheFirst() {
        val first = Box()
        val second = Box()
        CameraSession.begin(File("first.jpg"), front = false, first)
        val current = CameraSession.begin(File("second.jpg"), front = true, second)
        assertEquals("camera_unavailable", (first.result!!.exceptionOrNull() as CameraFailure).code)
        assertTrue(current.front)
        current.succeed(byteArrayOf(1, 2, 3))
        assertArrayEquals(byteArrayOf(1, 2, 3), second.result!!.getOrThrow())
        current.succeed(byteArrayOf(9))
        assertArrayEquals(byteArrayOf(1, 2, 3), second.result!!.getOrThrow())
    }

    @Test
    fun theCaptureActivityReturnsTheCameraFile() {
        val jpeg = jpeg(width = 3, height = 5)
        val file = File(context.cacheDir, "geeknative-camera/shot.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(jpeg)
        }
        val box = Box()
        CameraSession.begin(file, front = false, box)
        val activity = Robolectric.buildActivity(CameraCaptureActivity::class.java)
            .create(Bundle())
            .start()
            .resume()
            .get()

        activity.deliverCaptureResult(Activity.RESULT_OK)
        assertArrayEquals(jpeg, box.result!!.getOrThrow())
        assertFalse(file.exists())
        assertTrue(activity.isFinishing)
    }

    @Test
    fun dismissingTheCameraIsCancelled() {
        val file = File(context.cacheDir, "geeknative-camera/empty.jpg").apply {
            parentFile!!.mkdirs()
            writeBytes(ByteArray(0))
        }
        val box = Box()
        CameraSession.begin(file, front = true, box)
        val activity = Robolectric.buildActivity(CameraCaptureActivity::class.java)
            .create(Bundle())
            .start()
            .resume()
            .get()

        activity.deliverCaptureResult(Activity.RESULT_CANCELED)
        val error = box.result!!.exceptionOrNull() as CameraFailure
        assertEquals("cancelled", error.code)
        assertEquals("The camera was dismissed", error.message)
    }

    @Test
    fun theCaptureActivityFinishesWhenNothingIsWaiting() {
        val activity = Robolectric.buildActivity(CameraCaptureActivity::class.java).create().get()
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

private class Box : Continuation<ByteArray> {
    override val context: CoroutineContext = EmptyCoroutineContext
    var result: Result<ByteArray>? = null

    override fun resumeWith(result: Result<ByteArray>) {
        this.result = result
    }
}
