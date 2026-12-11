package dev.geeknative.imagemanipulator

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import org.json.JSONArray
import org.json.JSONObject

/**
 * Host plugin for `geeknative_image_manipulator`. One `invoke` entry, same JSON envelope as a native module.
 * Transforms use [Bitmap] and [Matrix]. The result is a file in the app cache directory.
 */
object ImageManipulatorPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        if (method != "manipulate") return err("method_not_found", "Unknown image_manipulator method '$method'")
        val body = runCatching { JSONObject(payloadJson) }.getOrNull()
            ?: return err("invalid_source", "The image could not be read")
        return try {
            val bitmap = decode(context, body.optString("uri"))
            val transformed = ImageTransforms.apply(bitmap, body.optJSONArray("actions") ?: JSONArray())
            if (transformed != bitmap) bitmap.recycle()
            ok(save(context, transformed, body.optJSONObject("save") ?: JSONObject()))
        } catch (error: ManipulateFailure) {
            err(error.code, error.message ?: "The image could not be changed")
        } catch (error: Exception) {
            err("invalid_source", error.message ?: "The image could not be read")
        }
    }

    private fun decode(context: Context, uri: String): Bitmap {
        if (uri.isBlank()) throw ManipulateFailure("invalid_source", "The image could not be read")
        val bytes = when {
            uri.startsWith("data:image/") -> decodeDataUrl(uri)
            uri.startsWith("file:") -> File(Uri.parse(uri).path ?: "").takeIf { it.exists() }?.readBytes()
            uri.startsWith("content:") -> context.contentResolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() }
            else -> File(uri).takeIf { it.exists() }?.readBytes()
        } ?: throw ManipulateFailure("invalid_source", "The image could not be read")
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            ?: throw ManipulateFailure("invalid_source", "The image could not be read")
    }

    private fun decodeDataUrl(uri: String): ByteArray? {
        val encoded = uri.substringAfter("base64,", "")
        if (encoded.isEmpty()) return null
        return runCatching { Base64.decode(encoded, Base64.DEFAULT) }.getOrNull()
    }

    private fun save(context: Context, bitmap: Bitmap, save: JSONObject): JSONObject {
        val formatName = save.optString("format", "jpeg")
        val compress = save.optDouble("compress", 1.0).let { if (it.isFinite()) it.coerceIn(0.0, 1.0) else 1.0 }
        val (format, extension, mime) = when (formatName) {
            "png" -> Triple(Bitmap.CompressFormat.PNG, "png", "image/png")
            "webp" -> Triple(webpFormat(), "webp", "image/webp")
            "jpeg" -> Triple(Bitmap.CompressFormat.JPEG, "jpg", "image/jpeg")
            else -> throw ManipulateFailure("invalid_action", "The save format is jpeg, png, or webp")
        }
        val encoded = ByteArrayOutputStream()
        val quality = (compress * 100).toInt().coerceIn(0, 100)
        if (!bitmap.compress(format, quality, encoded)) {
            throw ManipulateFailure("invalid_action", "The image could not be saved")
        }
        val bytes = encoded.toByteArray()
        val dir = File(context.cacheDir, "geeknative-image-manipulator").apply { mkdirs() }
        val file = File(dir, "image-${System.currentTimeMillis()}.$extension")
        FileOutputStream(file).use { it.write(bytes) }
        val width = bitmap.width
        val height = bitmap.height
        bitmap.recycle()
        return JSONObject()
            .put("uri", Uri.fromFile(file).toString())
            .put("width", width)
            .put("height", height)
            .put("mime_type", mime)
            .put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
    }

    private fun webpFormat(): Bitmap.CompressFormat {
        return if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY
        else @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP
    }

    private fun ok(value: Any): String = JSONObject().put("ok", true).put("data", value).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}

internal object ImageTransforms {
    fun apply(source: Bitmap, actions: JSONArray): Bitmap {
        var current = source
        for (index in 0 until actions.length()) {
            val action = actions.optJSONObject(index) ?: throw ManipulateFailure("invalid_action", "An action must be an object")
            val next = when (val op = action.optString("op")) {
                "resize" -> resize(current, action)
                "rotate" -> rotate(current, action.optDouble("degrees", 0.0))
                "flip" -> flip(current, action.optString("axis"))
                "crop" -> crop(current, action)
                else -> throw ManipulateFailure("invalid_action", "Unknown action '$op'")
            }
            if (next != current && current != source) current.recycle()
            current = next
        }
        return current
    }

    fun resize(source: Bitmap, action: JSONObject): Bitmap {
        val hasWidth = action.has("width") && !action.isNull("width")
        val hasHeight = action.has("height") && !action.isNull("height")
        if (!hasWidth && !hasHeight) throw ManipulateFailure("invalid_action", "A resize needs a width or a height")
        val width = if (hasWidth) action.getInt("width") else (source.width * (action.getInt("height").toFloat() / source.height)).toInt()
        val height = if (hasHeight) action.getInt("height") else (source.height * (action.getInt("width").toFloat() / source.width)).toInt()
        if (width < 1 || height < 1) throw ManipulateFailure("invalid_action", "A resize needs a positive size")
        return Bitmap.createScaledBitmap(source, width, height, true)
    }

    fun rotate(source: Bitmap, degrees: Double): Bitmap {
        if (!degrees.isFinite()) throw ManipulateFailure("invalid_action", "A rotation needs a number of degrees")
        val turns = ((degrees % 360.0) + 360.0) % 360.0
        if (turns == 0.0) return source
        if (turns == 90.0 || turns == 180.0 || turns == 270.0) return rotateSteps(source, turns.toInt())
        val radians = Math.toRadians(turns)
        val width = (source.width * kotlin.math.abs(kotlin.math.cos(radians)) + source.height * kotlin.math.abs(kotlin.math.sin(radians))).toInt().coerceAtLeast(1)
        val height = (source.width * kotlin.math.abs(kotlin.math.sin(radians)) + source.height * kotlin.math.abs(kotlin.math.cos(radians))).toInt().coerceAtLeast(1)
        val matrix = Matrix().apply {
            postTranslate(-source.width / 2f, -source.height / 2f)
            postRotate(turns.toFloat())
            postTranslate(width / 2f, height / 2f)
        }
        val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        android.graphics.Canvas(output).drawBitmap(source, matrix, null)
        return output
    }

    private fun rotateSteps(source: Bitmap, degrees: Int): Bitmap {
        val width = if (degrees == 180) source.width else source.height
        val height = if (degrees == 180) source.height else source.width
        val output = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        for (y in 0 until source.height) {
            for (x in 0 until source.width) {
                val nextX: Int
                val nextY: Int
                when (degrees) {
                    90 -> {
                        nextX = source.height - 1 - y
                        nextY = x
                    }
                    180 -> {
                        nextX = source.width - 1 - x
                        nextY = source.height - 1 - y
                    }
                    else -> {
                        nextX = y
                        nextY = source.width - 1 - x
                    }
                }
                output.setPixel(nextX, nextY, source.getPixel(x, y))
            }
        }
        return output
    }

    fun flip(source: Bitmap, axis: String): Bitmap {
        if (axis != "horizontal" && axis != "vertical") {
            throw ManipulateFailure("invalid_action", "A flip axis is horizontal or vertical")
        }
        val output = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
        for (y in 0 until source.height) {
            for (x in 0 until source.width) {
                val nextX = if (axis == "horizontal") source.width - 1 - x else x
                val nextY = if (axis == "vertical") source.height - 1 - y else y
                output.setPixel(nextX, nextY, source.getPixel(x, y))
            }
        }
        return output
    }

    fun crop(source: Bitmap, action: JSONObject): Bitmap {
        val originX = action.optInt("origin_x", -1)
        val originY = action.optInt("origin_y", -1)
        val width = action.optInt("width", 0)
        val height = action.optInt("height", 0)
        if (originX < 0 || originY < 0 || width < 1 || height < 1 || originX + width > source.width || originY + height > source.height) {
            throw ManipulateFailure("invalid_crop", "The crop leaves the image")
        }
        return Bitmap.createBitmap(source, originX, originY, width, height)
    }
}

internal class ManipulateFailure(val code: String, message: String) : Exception(message)
