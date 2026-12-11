package dev.geeknative.video

import android.net.Uri
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Player state shared by [VideoPlugin] and [VideoView].
 * The view applies this to a platform player. Commands do not open the network themselves.
 */
internal object VideoSession {
    var uri: String? = null
        private set
    var playing: Boolean = false
        private set
    var currentTime: Double = 0.0
        private set
    var duration: Double = 0.0
        private set
    var volume: Double = 1.0
        private set
    var muted: Boolean = false
        private set
    var loop: Boolean = false
        private set
    var playbackRate: Double = 1.0
        private set
    var status: String = "idle"
        private set
    var error: String? = null
        private set

    private val listeners = mutableListOf<() -> Unit>()

    fun addListener(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun removeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    fun reset() {
        uri = null
        playing = false
        currentTime = 0.0
        duration = 0.0
        volume = 1.0
        muted = false
        loop = false
        playbackRate = 1.0
        status = "idle"
        error = null
        notifyListeners()
    }

    fun handle(method: String, payloadJson: String): String {
        return when (method) {
            "replace" -> replace(payloadJson)
            "play" -> play()
            "pause" -> {
                playing = false
                notifyListeners()
                ok(null)
            }
            "replay" -> replay()
            "seek_by" -> {
                val seconds = number(payloadJson, "seconds") ?: return err("invalid_payload", "seconds must be a number")
                seek(currentTime + seconds)
            }
            "set_current_time" -> {
                val seconds = number(payloadJson, "seconds") ?: return err("invalid_payload", "seconds must be a number")
                seek(seconds)
            }
            "set_volume" -> {
                val value = number(payloadJson, "volume") ?: return err("invalid_payload", "volume must be a number")
                volume = value.coerceIn(0.0, 1.0)
                notifyListeners()
                ok(null)
            }
            "set_muted" -> {
                val value = bool(payloadJson, "muted") ?: return err("invalid_payload", "set_muted needs muted")
                muted = value
                notifyListeners()
                ok(null)
            }
            "set_loop" -> {
                val value = bool(payloadJson, "loop") ?: return err("invalid_payload", "set_loop needs loop")
                loop = value
                notifyListeners()
                ok(null)
            }
            "set_playback_rate" -> {
                val value = number(payloadJson, "rate") ?: return err("invalid_payload", "rate must be a number")
                playbackRate = value.coerceIn(0.0, 16.0)
                notifyListeners()
                ok(null)
            }
            "get_status" -> ok(snapshot())
            else -> err("method_not_found", "Unknown video method '$method'")
        }
    }

    fun noteReady(seconds: Double) {
        duration = seconds.coerceAtLeast(0.0)
        currentTime = clampTime(currentTime, duration)
        status = "readyToPlay"
        error = null
        notifyListeners()
    }

    fun noteError(message: String) {
        status = "error"
        playing = false
        error = message
        notifyListeners()
    }

    fun noteEnded() {
        if (loop) {
            currentTime = 0.0
            playing = true
        } else {
            playing = false
        }
        notifyListeners()
    }

    private fun replace(payloadJson: String): String {
        val payload = jsonObject(payloadJson) ?: return err("invalid_payload", "replace needs a uri")
        if (!payload.has("uri")) return err("invalid_payload", "replace needs a uri")
        if (payload.isNull("uri")) {
            val keptVolume = volume
            val keptMuted = muted
            val keptLoop = loop
            val keptRate = playbackRate
            uri = null
            playing = false
            currentTime = 0.0
            duration = 0.0
            status = "idle"
            error = null
            volume = keptVolume
            muted = keptMuted
            loop = keptLoop
            playbackRate = keptRate
            notifyListeners()
            return ok(null)
        }
        val raw = payload.optString("uri")
        if (videoUri(raw) == null) return err("invalid_payload", "replace needs an http, https, or file uri")
        uri = raw
        status = "loading"
        duration = 0.0
        currentTime = 0.0
        error = null
        notifyListeners()
        return ok(null)
    }

    private fun play(): String {
        if (uri == null) return err("no_source", "play needs a video source")
        playing = true
        notifyListeners()
        return ok(null)
    }

    private fun replay(): String {
        if (uri == null) return err("no_source", "replay needs a video source")
        currentTime = 0.0
        playing = true
        notifyListeners()
        return ok(null)
    }

    private fun seek(seconds: Double): String {
        currentTime = clampTime(seconds, duration)
        notifyListeners()
        return ok(null)
    }

    private fun snapshot(): JSONObject {
        val body = JSONObject()
            .put("status", status)
            .put("playing", playing)
            .put("current_time", currentTime)
            .put("duration", duration)
            .put("volume", volume)
            .put("muted", muted)
            .put("loop", loop)
            .put("playback_rate", playbackRate)
        uri?.let { body.put("uri", it) }
        error?.let { body.put("error", it) }
        return body
    }

    private fun notifyListeners() {
        listeners.toList().forEach { it() }
    }
}

internal fun videoUri(uri: String): String? {
    val scheme = Uri.parse(uri).scheme?.lowercase()
    return if (scheme == "http" || scheme == "https" || scheme == "file") uri else null
}

internal fun clampTime(seconds: Double, duration: Double): Double {
    val start = max(0.0, seconds)
    return if (duration > 0) min(duration, start) else start
}

private fun jsonObject(payloadJson: String): JSONObject? {
    return try {
        JSONObject(payloadJson)
    } catch (_: Exception) {
        null
    }
}

private fun number(payloadJson: String, key: String): Double? {
    val payload = jsonObject(payloadJson) ?: return null
    if (!payload.has(key) || payload.isNull(key)) return null
    val value = payload.optDouble(key)
    return if (value.isNaN()) null else value
}

private fun bool(payloadJson: String, key: String): Boolean? {
    val payload = jsonObject(payloadJson) ?: return null
    if (!payload.has(key) || payload.isNull(key)) return null
    return payload.optBoolean(key)
}

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()

internal fun timeChanged(currentMs: Int, targetSeconds: Double): Boolean {
    return abs(currentMs - (targetSeconds * 1000).toInt()) > 250
}
