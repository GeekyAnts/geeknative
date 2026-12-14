package dev.geeknative.crypto

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Host plugin for `geeknative_crypto`. One `invoke` entry, same JSON envelope as a native module.
 * MD2 and MD4 are unavailable. AES-192 is available.
 */
object CryptoPlugin {
    private val tagLengths = setOf(4, 8, 12, 13, 14, 15, 16)
    private val random = SecureRandom()

    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: android.content.Context, method: String, payloadJson: String): String {
        return when (method) {
            "digest" -> digest(payloadJson, asString = false)
            "digest_string" -> digest(payloadJson, asString = true)
            "get_random_bytes" -> randomBytes(payloadJson)
            "get_random_bytes_async" -> randomBytes(payloadJson)
            "get_random_values" -> randomValues(payloadJson)
            "random_uuid" -> ok(UUID.randomUUID().toString())
            "generate_key" -> generateKey(payloadJson)
            "import_key" -> importKey(payloadJson)
            "key_bytes" -> keyBytes(payloadJson)
            "key_encoded" -> keyEncoded(payloadJson)
            "aes_encrypt" -> aesEncrypt(payloadJson)
            "aes_decrypt" -> aesDecrypt(payloadJson)
            "sealed_from_combined" -> sealedFromCombined(payloadJson)
            "sealed_from_parts" -> sealedFromParts(payloadJson)
            "sealed_ciphertext" -> sealedCiphertext(payloadJson)
            "sealed_combined" -> sealedEncode(payloadJson, "combined")
            "sealed_iv" -> sealedEncode(payloadJson, "iv")
            "sealed_tag" -> sealedEncode(payloadJson, "tag")
            else -> err("method_not_found", "Unknown crypto method '$method'")
        }
    }

    private fun digest(payloadJson: String, asString: Boolean): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val algorithm = payload.optString("algorithm", "")
        if (algorithm == "md2" || algorithm == "md4") {
            return err("unavailable", "$algorithm is not available on this platform")
        }
        val name = when (algorithm) {
            "sha1" -> "SHA-1"
            "sha256" -> "SHA-256"
            "sha384" -> "SHA-384"
            "sha512" -> "SHA-512"
            "md5" -> "MD5"
            else -> return err("invalid_argument", "algorithm must be sha1, sha256, sha384, sha512, md5, md2, or md4")
        }
        val bytes: ByteArray
        val encoding: String
        if (asString) {
            if (!payload.has("data") || payload.opt("data") !is String) {
                return err("invalid_argument", "data must be a string")
            }
            encoding = payload.optString("encoding", "hex")
            if (encoding != "hex" && encoding != "base64") {
                return err("invalid_argument", "encoding must be hex or base64")
            }
            bytes = payload.getString("data").toByteArray(Charsets.UTF_8)
        } else {
            encoding = "hex"
            bytes = readBinary(payload.opt("data")) ?: return err("invalid_argument", "data must be bytes or base64")
        }
        val hash = try {
            val digest = java.security.MessageDigest.getInstance(name)
            digest.update(bytes)
            digest.digest()
        } catch (_: Exception) {
            return err("unavailable", "$algorithm is not available on this platform")
        }
        return if (asString) {
            ok(if (encoding == "base64") encodeBase64(hash) else toHex(hash))
        } else {
            ok(bytesJson(hash))
        }
    }

    private fun randomBytes(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val count = flooredCount(payload.opt("byte_count"))
            ?: return err("invalid_argument", "byte_count must be a number from 0 to 1024")
        val bytes = ByteArray(count)
        if (count > 0) random.nextBytes(bytes)
        return ok(bytesJson(bytes))
    }

    private fun randomValues(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val kind = payload.optString("kind", "")
        val width = kindWidth(kind) ?: return err("invalid_argument", "kind must be an integer typed array")
        if (!payload.has("length") || payload.opt("length") !is Number) {
            return err("invalid_argument", "length must be a non-negative integer")
        }
        val raw = (payload.get("length") as Number).toDouble()
        if (!raw.isFinite() || raw < 0) return err("invalid_argument", "length must be a non-negative integer")
        val length = kotlin.math.floor(raw).toInt()
        if (length > 65536 / width) return err("invalid_argument", "length exceeds 65536 bytes")
        val bytes = ByteArray(length * width)
        if (bytes.isNotEmpty()) random.nextBytes(bytes)
        return ok(JSONObject().put("kind", kind).put("values", integers(kind, bytes)))
    }

    private fun generateKey(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val size = if (payload.has("size")) payload.optInt("size") else 256
        if (size != 128 && size != 192 && size != 256) {
            return err("invalid_argument", "size must be 128, 192, or 256")
        }
        val bytes = ByteArray(size / 8)
        random.nextBytes(bytes)
        return ok(JSONObject().put("size", size).put("bytes", bytesJson(bytes)))
    }

    private fun importKey(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val bytes = keyMaterial(payload) ?: return err("invalid_argument", "key must be 16, 24, or 32 bytes")
        return ok(JSONObject().put("size", bytes.size * 8).put("bytes", bytesJson(bytes)))
    }

    private fun keyBytes(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val key = readKey(payload.opt("key")) ?: return err("invalid_argument", "key bytes must match size")
        return ok(bytesJson(key))
    }

    private fun keyEncoded(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val key = readKey(payload.opt("key")) ?: return err("invalid_argument", "key bytes must match size")
        val encoding = payload.optString("encoding", "")
        if (encoding != "hex" && encoding != "base64") {
            return err("invalid_argument", "encoding must be hex or base64")
        }
        return ok(if (encoding == "base64") encodeBase64(key) else toHex(key))
    }

    private fun aesEncrypt(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val key = readKey(payload.opt("key")) ?: return err("invalid_argument", "key must be 16, 24, or 32 bytes")
        val tagLength = if (payload.has("tag_length")) payload.optInt("tag_length") else 16
        if (tagLength !in tagLengths) {
            return err("invalid_argument", "tag_length must be 4, 8, 12, 13, 14, 15, or 16")
        }
        val plaintext = readBinary(payload.opt("plaintext"))
            ?: return err("invalid_argument", "plaintext must be bytes or base64")
        val iv = nonceBytes(if (payload.has("nonce")) payload.opt("nonce") else null)
        if (iv is String) return iv
        val nonce = iv as ByteArray
        val extra = optionalBinary(payload, "additional_data")
        if (extra is String) return extra
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(tagLength * 8, nonce))
            if (extra is ByteArray) cipher.updateAAD(extra)
            val out = cipher.doFinal(plaintext)
            if (out.size < tagLength) return err("encryption_failed", "AES-GCM encryption failed")
            ok(sealed(nonce, out.copyOfRange(0, out.size - tagLength), out.copyOfRange(out.size - tagLength, out.size)))
        } catch (_: Exception) {
            err("encryption_failed", "AES-GCM encryption failed")
        }
    }

    private fun aesDecrypt(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val key = readKey(payload.opt("key")) ?: return err("invalid_argument", "key must be 16, 24, or 32 bytes")
        val sealed = readSealed(payload.opt("sealed"))
            ?: return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
        val output = payload.optString("output", "bytes")
        if (output != "bytes" && output != "base64") {
            return err("invalid_argument", "output must be bytes or base64")
        }
        val extra = optionalBinary(payload, "additional_data")
        if (extra is String) return extra
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(
                Cipher.DECRYPT_MODE,
                SecretKeySpec(key, "AES"),
                GCMParameterSpec(sealed.tag.size * 8, sealed.iv),
            )
            if (extra is ByteArray) cipher.updateAAD(extra)
            val combined = sealed.ciphertext + sealed.tag
            val plain = cipher.doFinal(combined)
            ok(if (output == "base64") encodeBase64(plain) else bytesJson(plain))
        } catch (_: Exception) {
            err("decryption_failed", "AES-GCM authentication failed")
        }
    }

    private fun sealedFromCombined(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val combined = readBinary(payload.opt("combined"))
            ?: return err("invalid_argument", "combined must be bytes or base64")
        val ivLength = if (payload.has("iv_length")) payload.optInt("iv_length") else 12
        val tagLength = if (payload.has("tag_length")) payload.optInt("tag_length") else 16
        if (ivLength < 1 || tagLength !in tagLengths || ivLength + tagLength > combined.size) {
            return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
        }
        return ok(
            sealed(
                combined.copyOfRange(0, ivLength),
                combined.copyOfRange(ivLength, combined.size - tagLength),
                combined.copyOfRange(combined.size - tagLength, combined.size),
            ),
        )
    }

    private fun sealedFromParts(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val iv = readBinary(payload.opt("iv"))
        if (iv == null || iv.isEmpty()) {
            return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
        }
        if (payload.has("ciphertext_with_tag")) {
            val tagLength = if (payload.has("tag_length")) payload.optInt("tag_length") else 16
            val body = readBinary(payload.opt("ciphertext_with_tag"))
            if (body == null || tagLength !in tagLengths || body.size < tagLength) {
                return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
            }
            return ok(sealed(iv, body.copyOfRange(0, body.size - tagLength), body.copyOfRange(body.size - tagLength, body.size)))
        }
        val ciphertext = readBinary(payload.opt("ciphertext"))
        val tag = readBinary(payload.opt("tag"))
        if (ciphertext == null || tag == null || tag.size !in tagLengths) {
            return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
        }
        return ok(sealed(iv, ciphertext, tag))
    }

    private fun sealedCiphertext(payloadJson: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val sealed = readSealed(payload.opt("sealed"))
            ?: return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
        val encoding = payload.optString("encoding", "bytes")
        if (encoding != "bytes" && encoding != "base64") {
            return err("invalid_argument", "encoding must be bytes or base64")
        }
        val bytes = if (payload.optBoolean("include_tag", false)) sealed.ciphertext + sealed.tag else sealed.ciphertext
        return ok(if (encoding == "base64") encodeBase64(bytes) else bytesJson(bytes))
    }

    private fun sealedEncode(payloadJson: String, part: String): String {
        val payload = parse(payloadJson) ?: return badPayload()
        val sealed = readSealed(payload.opt("sealed"))
            ?: return err("invalid_sealed_data", "sealed data is shorter than the iv and the tag")
        val encoding = payload.optString("encoding", "bytes")
        if (encoding != "bytes" && encoding != "base64") {
            return err("invalid_argument", "encoding must be bytes or base64")
        }
        val bytes = when (part) {
            "iv" -> sealed.iv
            "tag" -> sealed.tag
            else -> sealed.iv + sealed.ciphertext + sealed.tag
        }
        return ok(if (encoding == "base64") encodeBase64(bytes) else bytesJson(bytes))
    }

    private fun nonceBytes(value: Any?): Any {
        if (value == null || value == JSONObject.NULL) {
            val bytes = ByteArray(12)
            random.nextBytes(bytes)
            return bytes
        }
        if (value !is JSONObject) return err("invalid_argument", "nonce must be a length or bytes")
        if (value.has("length")) {
            val raw = (value.opt("length") as? Number)?.toDouble()
            if (raw == null || !raw.isFinite() || kotlin.math.floor(raw) < 1) {
                return err("nonce_generation_failed", "nonce length must be positive")
            }
            val length = kotlin.math.floor(raw).toInt()
            val bytes = ByteArray(length)
            random.nextBytes(bytes)
            return bytes
        }
        if (value.has("bytes")) {
            val bytes = readBinary(value.opt("bytes"))
                ?: return err("invalid_argument", "nonce bytes must be bytes or base64")
            if (bytes.isEmpty()) return err("nonce_generation_failed", "nonce bytes are empty")
            return bytes
        }
        return err("invalid_argument", "nonce must be a length or bytes")
    }

    private fun optionalBinary(payload: JSONObject, name: String): Any? {
        if (!payload.has(name) || payload.isNull(name)) return null
        return readBinary(payload.opt(name)) ?: err("invalid_argument", "$name must be bytes or base64")
    }

    private data class Parts(val iv: ByteArray, val ciphertext: ByteArray, val tag: ByteArray)

    private fun readSealed(value: Any?): Parts? {
        if (value !is JSONObject) return null
        val iv = readBinary(value.opt("iv")) ?: return null
        val ciphertext = readBinary(value.opt("ciphertext")) ?: return null
        val tag = readBinary(value.opt("tag")) ?: return null
        if (iv.isEmpty() || tag.size !in tagLengths) return null
        return Parts(iv, ciphertext, tag)
    }

    private fun readKey(value: Any?): ByteArray? {
        if (value !is JSONObject) return null
        val bytes = readBinary(value.opt("bytes")) ?: return null
        if (bytes.size != 16 && bytes.size != 24 && bytes.size != 32) return null
        if (value.has("size") && value.optInt("size") != bytes.size * 8) return null
        return bytes
    }

    private fun keyMaterial(payload: JSONObject): ByteArray? {
        if (payload.has("bytes")) return validKey(readBinary(payload.opt("bytes")))
        val encoded = payload.optString("encoded", "")
        val bytes = when (payload.optString("encoding", "")) {
            "hex" -> decodeHex(encoded)
            "base64" -> decodeBase64(encoded)
            else -> null
        }
        return validKey(bytes)
    }

    private fun validKey(bytes: ByteArray?): ByteArray? {
        if (bytes == null) return null
        return if (bytes.size == 16 || bytes.size == 24 || bytes.size == 32) bytes else null
    }

    private fun sealed(iv: ByteArray, ciphertext: ByteArray, tag: ByteArray): JSONObject {
        return JSONObject()
            .put("iv", bytesJson(iv))
            .put("ciphertext", bytesJson(ciphertext))
            .put("tag", bytesJson(tag))
            .put("iv_size", iv.size)
            .put("tag_size", tag.size)
            .put("combined_size", iv.size + ciphertext.size + tag.size)
    }

    private fun kindWidth(kind: String): Int? {
        return when (kind) {
            "int8", "uint8", "uint8_clamped" -> 1
            "int16", "uint16" -> 2
            "int32", "uint32" -> 4
            else -> null
        }
    }

    private fun integers(kind: String, bytes: ByteArray): JSONArray {
        val width = kindWidth(kind) ?: 1
        val signed = kind == "int8" || kind == "int16" || kind == "int32"
        val values = JSONArray()
        var offset = 0
        while (offset + width <= bytes.size) {
            var unsigned = 0L
            for (shift in 0 until width) {
                unsigned = unsigned or ((bytes[offset + shift].toLong() and 0xff) shl (8 * shift))
            }
            val value = if (signed) {
                val bits = width * 8
                val sign = 1L shl (bits - 1)
                if (unsigned and sign != 0L) unsigned or (-1L shl bits) else unsigned
            } else {
                unsigned
            }
            values.put(value)
            offset += width
        }
        return values
    }

    private fun readBinary(value: Any?): ByteArray? {
        if (value is JSONArray) {
            val out = ByteArray(value.length())
            for (index in 0 until value.length()) {
                val number = value.opt(index) as? Number ?: return null
                val raw = number.toDouble()
                val byte = raw.toInt()
                if (raw != byte.toDouble() || byte < 0 || byte > 255) return null
                out[index] = byte.toByte()
            }
            return out
        }
        if (value is String) return decodeBase64(value)
        return null
    }

    private fun flooredCount(value: Any?): Int? {
        val number = value as? Number ?: return null
        val raw = number.toDouble()
        if (!raw.isFinite()) return null
        val count = kotlin.math.floor(raw).toInt()
        if (count < 0 || count > 1024) return null
        return count
    }

    private fun bytesJson(data: ByteArray): JSONArray {
        val array = JSONArray()
        for (byte in data) array.put(byte.toInt() and 0xff)
        return array
    }

    private fun toHex(data: ByteArray): String {
        return data.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    private fun decodeHex(text: String): ByteArray? {
        if (text.length % 2 != 0) return null
        val out = ByteArray(text.length / 2)
        for (index in out.indices) {
            val byte = text.substring(index * 2, index * 2 + 2).toIntOrNull(16) ?: return null
            out[index] = byte.toByte()
        }
        return out
    }

    private fun encodeBase64(data: ByteArray): String {
        return Base64.encodeToString(data, Base64.NO_WRAP)
    }

    private fun decodeBase64(text: String): ByteArray? {
        if (!text.matches(Regex("^[A-Za-z0-9+/]*={0,2}$"))) return null
        if (text.contains('=') && text.length % 4 != 0) return null
        return try {
            Base64.decode(text, Base64.DEFAULT)
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    private fun parse(payloadJson: String): JSONObject? {
        val trimmed = payloadJson.trim()
        if (trimmed.isEmpty()) return JSONObject()
        return try {
            JSONObject(trimmed)
        } catch (_: Exception) {
            null
        }
    }

    private fun badPayload(): String = err("invalid_argument", "crypto payload is not JSON")

    private fun ok(data: Any): String = JSONObject().put("ok", true).put("data", data).toString()

    private fun err(code: String, message: String): String {
        return JSONObject().put("ok", false).put("code", code).put("message", message).toString()
    }
}
