package dev.geeknative.speech

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Host plugin for `geeknative_speech`. One `invoke` entry, same JSON envelope as a native module.
 * `pause` and `resume` are unavailable, matching Android's speech API.
 */
object SpeechPlugin {
    fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "speak" -> SpeechEngine.speak(context, payloadJson)
            "stop" -> SpeechEngine.stop()
            "pause" -> err("unavailable", "pause is not available on Android")
            "resume" -> err("unavailable", "resume is not available on Android")
            "is_speaking" -> ok(SpeechEngine.isSpeaking())
            "get_voices" -> SpeechEngine.voices(context)
            else -> err("method_not_found", "Unknown speech method '$method'")
        }
    }
}

internal object SpeechEngine {
    private val lock = Any()
    private var engine: TextToSpeech? = null
    private var ready = false
    private val waiting = ArrayDeque<Utterance>()

    fun speak(context: Context, payloadJson: String): String {
        val payload = jsonObject(payloadJson) ?: return err("invalid_payload", "Speech payload is not JSON")
        if (!payload.has("text") || payload.isNull("text")) return err("invalid_payload", "speak needs text")
        val text = payload.optString("text")
        val limit = TextToSpeech.getMaxSpeechInputLength()
        if (text.length > limit) return err("input_too_long", "text is longer than the $limit character limit")
        val utterance = Utterance(
            text = text,
            language = payload.optionalString("language"),
            pitch = payload.optionalDouble("pitch"),
            rate = payload.optionalDouble("rate"),
            volume = payload.optionalDouble("volume"),
            voice = payload.optionalString("voice"),
        )
        val tts = engine(context) ?: return err("speech_unavailable", "Speech synthesis is not available")
        synchronized(lock) {
            if (ready) speakNow(tts, utterance) else waiting.add(utterance)
        }
        return ok(null)
    }

    fun stop(): String {
        synchronized(lock) {
            waiting.clear()
            engine?.stop()
        }
        return ok(null)
    }

    fun isSpeaking(): Boolean {
        val tts = engine ?: return false
        return tts.isSpeaking
    }

    fun voices(context: Context): String {
        val tts = engine(context) ?: return err("speech_unavailable", "Speech synthesis is not available")
        if (!ready) return ok(JSONArray())
        val records = try {
            tts.voices.orEmpty().map { voice -> voiceRecord(voice) }
        } catch (_: RuntimeException) {
            return err("speech_unavailable", "Speech synthesis is not available")
        }
        val array = JSONArray()
        records.forEach { array.put(it) }
        return ok(array)
    }

    fun reset() {
        synchronized(lock) {
            waiting.clear()
            engine?.shutdown()
            engine = null
            ready = false
        }
    }

    private fun engine(context: Context): TextToSpeech? {
        synchronized(lock) {
            engine?.let { return it }
            return try {
                val created = TextToSpeech(context.applicationContext) { status ->
                    synchronized(lock) {
                        ready = status == TextToSpeech.SUCCESS
                        val current = engine
                        if (ready && current != null) {
                            val queued = waiting.toList()
                            waiting.clear()
                            queued.forEach { speakNow(current, it) }
                        } else {
                            waiting.clear()
                        }
                    }
                }
                engine = created
                created
            } catch (_: RuntimeException) {
                null
            }
        }
    }

    private fun speakNow(tts: TextToSpeech, utterance: Utterance) {
        utterance.pitch?.let { tts.setPitch(it.toFloat()) }
        utterance.rate?.let { tts.setSpeechRate(it.toFloat()) }
        tts.language = utterance.language?.let { tag ->
            val locale = Locale.forLanguageTag(tag)
            val available = tts.isLanguageAvailable(locale)
            if (available == TextToSpeech.LANG_MISSING_DATA || available == TextToSpeech.LANG_NOT_SUPPORTED) {
                Locale.getDefault()
            } else {
                locale
            }
        } ?: Locale.getDefault()
        utterance.voice?.let { name ->
            tts.voices?.firstOrNull { it.name == name }?.let { tts.setVoice(it) }
        }
        val params = Bundle()
        utterance.volume?.let { volume ->
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.coerceIn(0.0, 1.0).toFloat())
        }
        tts.speak(utterance.text, TextToSpeech.QUEUE_ADD, params, "geeknative")
    }

    private fun voiceRecord(voice: Voice): JSONObject {
        val quality = if (voice.quality > Voice.QUALITY_NORMAL) "Enhanced" else "Default"
        return JSONObject()
            .put("identifier", voice.name)
            .put("name", voice.name)
            .put("quality", quality)
            .put("language", voice.locale.toLanguageTag())
    }

    private data class Utterance(
        val text: String,
        val language: String?,
        val pitch: Double?,
        val rate: Double?,
        val volume: Double?,
        val voice: String?,
    )
}

private fun jsonObject(payloadJson: String): JSONObject? {
    return try {
        JSONObject(payloadJson)
    } catch (_: Exception) {
        null
    }
}

private fun JSONObject.optionalString(key: String): String? {
    if (!has(key) || isNull(key)) return null
    return optString(key)
}

private fun JSONObject.optionalDouble(key: String): Double? {
    if (!has(key) || isNull(key)) return null
    return optDouble(key)
}

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
