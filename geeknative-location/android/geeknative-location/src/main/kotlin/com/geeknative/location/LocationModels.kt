package com.geeknative.location

import org.json.JSONObject

/** geeknative-location 0.1.0. Foreground location plugin for Android. */
const val GEEKNATIVE_LOCATION_VERSION = "0.1.0"

enum class LocationAccuracy {
    HIGH,
    BALANCED,
    LOW,
    LOWEST,
}

enum class LocationErrorCode(val wire: String) {
    NOT_INSTALLED("not_installed"),
    PERMISSION_DENIED("permission_denied"),
    PERMISSION_RESTRICTED("permission_restricted"),
    LOCATION_SERVICES_DISABLED("location_services_disabled"),
    PROVIDER_UNAVAILABLE("provider_unavailable"),
    TIMEOUT("timeout"),
    LOCATION_UNAVAILABLE("location_unavailable"),
    INVALID_CONFIGURATION("invalid_configuration"),
    INVALID_LOCATION("invalid_location"),
    REQUEST_CANCELLED("request_cancelled"),
    SDK_DISPOSED("sdk_disposed"),
    INTERNAL("internal"),
}

class LocationException(
    val code: LocationErrorCode,
    message: String,
    val detail: String? = null,
) : Exception(message)

enum class LocationPermissionAccuracy {
    PRECISE,
    APPROXIMATE,
    NONE,
}

data class LocationPermission(
    val status: String,
    val granted: Boolean,
    val accuracy: LocationPermissionAccuracy,
    val canAskAgain: Boolean,
) {
    internal fun toJson(): JSONObject = JSONObject()
        .put("status", status)
        .put("granted", granted)
        .put("precise", accuracy == LocationPermissionAccuracy.PRECISE)
        .put("canAskAgain", canAskAgain)
}

data class LocationOptions(
    val accuracy: LocationAccuracy = LocationAccuracy.BALANCED,
    val distanceInterval: Double = 0.0,
    val timeoutMs: Long = 15_000,
    val maximumAgeMs: Long = 0,
)

data class GeoLocation(
    val latitude: Double,
    val longitude: Double,
    val accuracy: Double,
    val altitude: Double? = null,
    val altitudeAccuracy: Double? = null,
    val speed: Double? = null,
    val heading: Double? = null,
    val timestamp: Long,
    val source: String? = null,
) {
    internal fun toJson(): JSONObject {
        val obj = JSONObject()
            .put("latitude", latitude)
            .put("longitude", longitude)
            .put("accuracy", accuracy)
            .put("timestamp", timestamp)
        altitude?.let { obj.put("altitude", it) }
        altitudeAccuracy?.let { obj.put("altitudeAccuracy", it) }
        speed?.let { obj.put("speed", it) }
        heading?.let { obj.put("heading", it) }
        source?.let { obj.put("source", it) }
        return obj
    }
}

internal fun parseAccuracy(raw: String?): LocationAccuracy = when (raw) {
    "high" -> LocationAccuracy.HIGH
    "low" -> LocationAccuracy.LOW
    "lowest" -> LocationAccuracy.LOWEST
    else -> LocationAccuracy.BALANCED
}

internal fun okEnvelope(data: Any?): String =
    JSONObject().put("ok", true).put("data", data ?: JSONObject.NULL).toString()

internal fun errEnvelope(code: LocationErrorCode, message: String, detail: String? = null): String {
    val obj = JSONObject()
        .put("ok", false)
        .put("code", code.wire)
        .put("message", message)
    if (detail != null) obj.put("detail", detail)
    return obj.toString()
}
