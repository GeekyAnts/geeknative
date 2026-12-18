package dev.geeknative.imagemanipulator

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Color
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ImageManipulatorHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(ImageManipulatorPlugin.invoke(context, "resize", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("resize"))
    }

    @Test
    fun aMissingFileIsAnInvalidSource() = runBlocking {
        val body = JSONObject(ImageManipulatorPlugin.invoke(context, "manipulate", """{"uri":"file:///missing.jpg","actions":[],"save":{"format":"png","compress":1}}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_source", body.getString("code"))
    }

    @Test
    fun cropRotateAndFlipATwoByTwoBitmap() {
        val square = bitmap(2, 2)
        square.setPixel(0, 0, Color.RED)
        square.setPixel(1, 0, Color.BLUE)
        square.setPixel(0, 1, Color.GREEN)
        square.setPixel(1, 1, Color.WHITE)
        val cropped = ImageTransforms.crop(square, JSONObject().put("origin_x", 1).put("origin_y", 0).put("width", 1).put("height", 1))
        assertEquals(1, cropped.width)
        assertEquals(1, cropped.height)
        assertEquals(Color.BLUE, cropped.getPixel(0, 0))

        val wide = bitmap(2, 1)
        wide.setPixel(0, 0, Color.RED)
        wide.setPixel(1, 0, Color.BLUE)
        val turned = ImageTransforms.rotate(wide, 90.0)
        assertEquals(1, turned.width)
        assertEquals(2, turned.height)
        assertEquals(Color.RED, turned.getPixel(0, 0))
        assertEquals(Color.BLUE, turned.getPixel(0, 1))

        val flipped = ImageTransforms.flip(wide, "horizontal")
        assertEquals(Color.BLUE, flipped.getPixel(0, 0))
        assertEquals(Color.RED, flipped.getPixel(1, 0))
    }

    @Test
    fun aCropThatLeavesTheImageIsInvalidCrop() {
        val square = bitmap(2, 2)
        val error = runCatching {
            ImageTransforms.apply(square, JSONArray().put(JSONObject().put("op", "crop").put("origin_x", 1).put("origin_y", 1).put("width", 2).put("height", 1)))
        }.exceptionOrNull() as ManipulateFailure
        assertEquals("invalid_crop", error.code)
    }

    @Test
    fun anUnknownActionIsInvalidAction() {
        val square = bitmap(2, 2)
        val error = runCatching {
            ImageTransforms.apply(square, JSONArray().put(JSONObject().put("op", "extent")))
        }.exceptionOrNull() as ManipulateFailure
        assertEquals("invalid_action", error.code)
    }

    private fun bitmap(width: Int, height: Int): Bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
}
