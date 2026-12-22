package dev.geeknative.analytics

import android.content.Context
import org.json.JSONObject

/**
 * Host plugin for `geeknative_analytics`. One `invoke` entry, same JSON envelope as a native module.
 * Calls fan out to every provider passed to [use].
 */
object AnalyticsPlugin {
    private val gate = Any()
    private val providers = mutableListOf<AnalyticsProvider>()
    private var collectionEnabled = true
    private val eventMethods = setOf("track", "screen", "identify", "set_user_property")
    private const val NAME_MESSAGE =
        "name must be 1 to 40 characters, start with a letter, and contain only letters, digits, and underscores"

    /** Adds a provider. A later platform implements [AnalyticsProvider] and is registered once. */
    fun use(provider: AnalyticsProvider) {
        synchronized(gate) { providers.add(provider) }
    }

    /** Registers Google Analytics when a Firebase app is already configured. */
    fun useGoogleAnalytics(context: Context) {
        val provider = GoogleAnalyticsProvider.install(context) ?: return
        use(provider)
    }

    /** Drops registered providers. Tests use this between cases. */
    fun resetProviders() {
        synchronized(gate) {
            providers.clear()
            collectionEnabled = true
        }
    }

    fun invoke(@Suppress("UNUSED_PARAMETER") context: Context, method: String, payloadJson: String): String {
        val parsed = when (val result = parse(method, payloadJson)) {
            is ParseResult.Error -> return result.envelope
            is ParseResult.Ok -> result.value
        }
        val snapshot = synchronized(gate) { providers.toList() to collectionEnabled }
        if (snapshot.first.isEmpty()) return err("not_configured", "No analytics provider is registered")
        if (!snapshot.second && method in eventMethods) return ok()
        for (provider in snapshot.first) deliver(provider, method, parsed)
        return ok()
    }

    private fun deliver(provider: AnalyticsProvider, method: String, parsed: Parsed) {
        when (parsed) {
            is Parsed.Event -> if (method == "screen") provider.screen(parsed.name, parsed.params) else provider.track(parsed.name, parsed.params)
            is Parsed.Identify -> provider.identify(parsed.userId)
            is Parsed.Property -> provider.setUserProperty(parsed.name, parsed.value)
            Parsed.Reset -> provider.reset()
            is Parsed.Collection -> {
                synchronized(gate) { collectionEnabled = parsed.enabled }
                provider.setCollectionEnabled(parsed.enabled)
            }
        }
    }

    private fun parse(method: String, payloadJson: String): ParseResult {
        val payload = try {
            JSONObject(payloadJson)
        } catch (_: Exception) {
            return ParseResult.Error(err("invalid_payload", "Analytics payload is not JSON"))
        }
        return when (method) {
            "track", "screen" -> parseEvent(payload)
            "identify" -> parseIdentify(payload)
            "set_user_property" -> parseProperty(payload)
            "reset" -> ParseResult.Ok(Parsed.Reset)
            "set_collection_enabled" -> parseCollection(payload)
            else -> ParseResult.Error(err("method_not_found", "Unknown analytics method '$method'"))
        }
    }

    private fun parseEvent(payload: JSONObject): ParseResult {
        val name = payload.optString("name", "")
        if (!validName(name)) return ParseResult.Error(err("invalid_payload", NAME_MESSAGE))
        if (!payload.has("params") || payload.isNull("params")) {
            return ParseResult.Ok(Parsed.Event(name, emptyMap()))
        }
        val raw = payload.optJSONObject("params")
            ?: return ParseResult.Error(err("invalid_payload", "params must be an object"))
        if (raw.length() > 25) return ParseResult.Error(err("invalid_payload", "at most 25 params"))
        val params = linkedMapOf<String, AnalyticsValue>()
        val keys = raw.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            if (!validName(key)) return ParseResult.Error(err("invalid_payload", NAME_MESSAGE))
            val value = analyticsValue(raw.get(key))
                ?: return ParseResult.Error(err("invalid_payload", "param values must be a string, number, or bool"))
            if (value is AnalyticsValue.Text && value.value.length > 100) {
                return ParseResult.Error(err("invalid_payload", "string values must be at most 100 characters"))
            }
            params[key] = value
        }
        return ParseResult.Ok(Parsed.Event(name, params))
    }

    private fun parseIdentify(payload: JSONObject): ParseResult {
        if (!payload.has("user_id")) return ParseResult.Error(err("invalid_payload", "user id must be a string or null"))
        if (payload.isNull("user_id")) return ParseResult.Ok(Parsed.Identify(null))
        val userId = payload.opt("user_id") as? String
            ?: return ParseResult.Error(err("invalid_payload", "user id must be 1 to 100 characters"))
        if (userId.isEmpty() || userId.length > 100) {
            return ParseResult.Error(err("invalid_payload", "user id must be 1 to 100 characters"))
        }
        return ParseResult.Ok(Parsed.Identify(userId))
    }

    private fun parseProperty(payload: JSONObject): ParseResult {
        val name = payload.optString("name", "")
        if (!validName(name)) return ParseResult.Error(err("invalid_payload", NAME_MESSAGE))
        if (!payload.has("value")) {
            return ParseResult.Error(err("invalid_payload", "param values must be a string, number, or bool"))
        }
        val value = analyticsValue(payload.get("value"))
            ?: return ParseResult.Error(err("invalid_payload", "param values must be a string, number, or bool"))
        if (value is AnalyticsValue.Text && value.value.length > 100) {
            return ParseResult.Error(err("invalid_payload", "string values must be at most 100 characters"))
        }
        return ParseResult.Ok(Parsed.Property(name, value))
    }

    private fun parseCollection(payload: JSONObject): ParseResult {
        if (!payload.has("enabled") || payload.opt("enabled") !is Boolean) {
            return ParseResult.Error(err("invalid_payload", "enabled must be a bool"))
        }
        return ParseResult.Ok(Parsed.Collection(payload.getBoolean("enabled")))
    }

    private fun analyticsValue(value: Any?): AnalyticsValue? {
        return when (value) {
            is String -> AnalyticsValue.Text(value)
            is Boolean -> AnalyticsValue.Bool(value)
            is Number -> {
                val number = value.toDouble()
                if (number.isFinite()) AnalyticsValue.Number(number) else null
            }
            else -> null
        }
    }

    private fun validName(name: String): Boolean {
        return name.matches(Regex("^[A-Za-z][A-Za-z0-9_]{0,39}$"))
    }

    private fun ok(): String = JSONObject().put("ok", true).put("data", JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()

    private sealed class Parsed {
        data class Event(val name: String, val params: Map<String, AnalyticsValue>) : Parsed()
        data class Identify(val userId: String?) : Parsed()
        data class Property(val name: String, val value: AnalyticsValue) : Parsed()
        data object Reset : Parsed()
        data class Collection(val enabled: Boolean) : Parsed()
    }

    private sealed class ParseResult {
        data class Ok(val value: Parsed) : ParseResult()
        data class Error(val envelope: String) : ParseResult()
    }
}
