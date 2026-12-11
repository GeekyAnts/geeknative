package dev.geeknative.blob

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Host plugin for `geeknative_blob`. One `invoke` entry, same JSON envelope as a native module.
 */
object BlobPlugin {
    private class Entry(val bytes: ByteArray, val mimeType: String)

    private val blobs = LinkedHashMap<String, Entry>()
    private var nextId = 1L
    private val gate = Any()

    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return synchronized(gate) {
            if (method != "create" && method != "slice" && method != "text" && method != "bytes" && method != "release") {
                return@synchronized err("method_not_found", "Unknown blob method '$method'")
            }
            val payload = try {
                JSONObject(payloadJson)
            } catch (_: JSONException) {
                return@synchronized err("invalid_payload", "Blob payload is not JSON")
            }
            try {
                if (method == "create") return@synchronized create(payload)
                if (!payload.has("id") || payload.isNull("id") || payload.get("id") !is String) {
                    return@synchronized err("type_error", "Blob id must be a string")
                }
                val id = payload.getString("id")
                val entry = blobs[id] ?: return@synchronized err("not_found", "Unknown blob '$id'")
                when (method) {
                    "release" -> {
                        blobs.remove(id)
                        ok(null)
                    }
                    "text" -> ok(String(entry.bytes, Charsets.UTF_8))
                    "bytes" -> ok(encodeBase64(entry.bytes))
                    else -> slice(entry.bytes, payload)
                }
            } catch (_: JSONException) {
                err("invalid_payload", "Blob payload is not JSON")
            }
        }
    }

    private fun create(payload: JSONObject): String {
        if (payload.has("parts") && payload.isNull("parts")) return err("type_error", "Blob parts must be an array")
        if (payload.has("parts") && payload.get("parts") !is JSONArray) return err("type_error", "Blob parts must be an array")
        val endings = when {
            !payload.has("endings") || payload.isNull("endings") -> "transparent"
            payload.get("endings") !is String -> {
                return err(
                    "type_error",
                    "Provided '${payload.get("endings")}' endings value is not a valid enum value of EndingType, try 'native' or 'transparent'",
                )
            }
            else -> payload.getString("endings")
        }
        if (endings != "transparent" && endings != "native") {
            return err(
                "type_error",
                "Provided '$endings' endings value is not a valid enum value of EndingType, try 'native' or 'transparent'",
            )
        }
        val rawType = when {
            !payload.has("type") || payload.isNull("type") -> ""
            payload.get("type") !is String -> return err("type_error", "Blob type must be a string")
            else -> payload.getString("type")
        }
        val parts = if (payload.has("parts")) payload.getJSONArray("parts") else JSONArray()
        val out = java.io.ByteArrayOutputStream()
        for (index in 0 until parts.length()) {
            val part = parts.get(index)
            if (part !is JSONObject) return err("type_error", "Blob part must be text, base64, or a blob id")
            when (val built = partBytes(part, endings == "native")) {
                is PartFailure -> return err(built.code, built.message)
                is PartBytes -> out.write(built.bytes)
            }
        }
        return store(out.toByteArray(), normalizeType(rawType))
    }

    private fun partBytes(part: JSONObject, native: Boolean): PartResult {
        val kinds = listOf("text", "base64", "blob").filter { part.has(it) && !part.isNull(it) }
        if (kinds.size != 1) return PartFailure("type_error", "Blob part must be text, base64, or a blob id")
        return when (kinds[0]) {
            "text" -> {
                if (part.get("text") !is String) return PartFailure("type_error", "Blob part must be text, base64, or a blob id")
                val text = if (native) toNativeNewlines(part.getString("text")) else part.getString("text")
                PartBytes(text.toByteArray(Charsets.UTF_8))
            }
            "base64" -> {
                if (part.get("base64") !is String) return PartFailure("type_error", "Blob part must be text, base64, or a blob id")
                val decoded = decodeBase64(part.getString("base64"))
                    ?: return PartFailure("invalid_argument", "Blob part base64 is invalid")
                PartBytes(decoded)
            }
            else -> {
                if (part.get("blob") !is String) return PartFailure("type_error", "Blob part must be text, base64, or a blob id")
                val id = part.getString("blob")
                val nested = blobs[id] ?: return PartFailure("not_found", "Unknown blob '$id'")
                PartBytes(nested.bytes)
            }
        }
    }

    private fun slice(bytes: ByteArray, payload: JSONObject): String {
        val start = when (val read = optionalIndex(payload, "start")) {
            is IndexFailure -> return err("type_error", read.message)
            is IndexValue -> read.value
        }
        val end = when (val read = optionalIndex(payload, "end")) {
            is IndexFailure -> return err("type_error", read.message)
            is IndexValue -> read.value
        }
        val rawType = when {
            !payload.has("type") || payload.isNull("type") -> ""
            payload.get("type") !is String -> return err("type_error", "Blob type must be a string")
            else -> payload.getString("type")
        }
        val size = bytes.size.toLong()
        val from = clampIndex(start, size, 0)
        val to = clampIndex(end, size, size)
        if (from > Int.MAX_VALUE || to > Int.MAX_VALUE) return err("invalid_argument", "Blob slice is out of range")
        val fromInt = from.toInt()
        val toInt = to.toInt()
        val sliced = if (toInt <= fromInt) ByteArray(0) else bytes.copyOfRange(fromInt, toInt)
        return store(sliced, normalizeType(rawType))
    }

    private fun optionalIndex(payload: JSONObject, key: String): IndexRead {
        if (!payload.has(key) || payload.isNull(key)) return IndexValue(null)
        val value = payload.get(key)
        if (value !is Number || value is Double && value % 1.0 != 0.0) {
            return IndexFailure("Blob slice $key must be an integer")
        }
        return IndexValue(value.toLong())
    }

    private fun clampIndex(value: Long?, size: Long, defaultValue: Long): Long {
        val raw = value ?: return defaultValue
        return if (raw < 0) {
            if (raw == Long.MIN_VALUE || -raw >= size) 0 else size + raw
        } else {
            minOf(raw, size)
        }
    }

    private fun normalizeType(type: String): String {
        val out = StringBuilder(type.length)
        for (char in type) {
            val code = char.code
            if (code < 0x20 || code > 0x7E) return ""
            out.append(if (code in 65..90) Char(code + 32) else char)
        }
        return out.toString()
    }

    private fun toNativeNewlines(text: String): String {
        val out = StringBuilder(text.length)
        var prevCr = false
        for (char in text) {
            if (char == '\r') {
                out.append('\n')
                prevCr = true
                continue
            }
            if (!prevCr || char != '\n') out.append(char)
            prevCr = false
        }
        return out.toString()
    }

    private fun store(bytes: ByteArray, mimeType: String): String {
        val id = nextId.toString()
        nextId += 1
        blobs[id] = Entry(bytes, mimeType)
        return ok(JSONObject().put("id", id).put("size", bytes.size).put("mime_type", mimeType))
    }
}

private sealed interface PartResult
private class PartBytes(val bytes: ByteArray) : PartResult
private class PartFailure(val code: String, val message: String) : PartResult

private sealed interface IndexRead
private class IndexValue(val value: Long?) : IndexRead
private class IndexFailure(val message: String) : IndexRead

private fun encodeBase64(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)

private fun decodeBase64(text: String): ByteArray? {
    if (text.length % 4 != 0) return null
    var padding = 0
    var index = text.length - 1
    while (index >= 0 && text[index] == '=') {
        padding += 1
        index -= 1
    }
    if (padding > 2 || text.count { it == '=' } != padding) return null
    var cursor = 0
    while (cursor < text.length) {
        val group = intArrayOf(
            text[cursor].code,
            text[cursor + 1].code,
            text[cursor + 2].code,
            text[cursor + 3].code,
        )
        if (group[0] == 61 || group[1] == 61 || (group[2] == 61 && group[3] != 61)) return null
        if (cursor + 4 < text.length && (group[2] == 61 || group[3] == 61)) return null
        if (group.any { code -> code != 61 && alphabetValue(code) < 0 }) return null
        cursor += 4
    }
    return try {
        Base64.decode(text, Base64.NO_WRAP)
    } catch (_: IllegalArgumentException) {
        null
    }
}

private fun alphabetValue(code: Int): Int = when (code) {
    in 65..90 -> code - 65
    in 97..122 -> code - 97 + 26
    in 48..57 -> code - 48 + 52
    43 -> 62
    47 -> 63
    else -> -1
}

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
