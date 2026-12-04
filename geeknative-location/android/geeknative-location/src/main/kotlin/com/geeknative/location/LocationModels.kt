package com.geeknative.location

import java.util.concurrent.atomic.AtomicBoolean

/** geeknative-location 0.1.0. Foreground location only. */
const val GEEKNATIVE_LOCATION_VERSION = "0.1.0"

enum class LocationAccuracy {
    HIGH,
    BALANCED,
    LOW,
    LOWEST,
}

enum class LocationErrorCode {
    PERMISSION_DENIED,
    PERMISSION_RESTRICTED,
    LOCATION_SERVICES_DISABLED,
    PROVIDER_UNAVAILABLE,
    TIMEOUT,
    LOCATION_UNAVAILABLE,
    INVALID_CONFIGURATION,
    INVALID_LOCATION,
    REQUEST_CANCELLED,
    SDK_DISPOSED,
    INTERNAL,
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
    val granted: Boolean,
    val accuracy: LocationPermissionAccuracy,
    val canAskAgain: Boolean,
)

data class LocationOptions(
    val accuracy: LocationAccuracy = LocationAccuracy.BALANCED,
    val distanceInterval: Double = 0.0,
    val timeIntervalMs: Long = 0,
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
)

sealed class LocationResult {
    data class Success(val location: GeoLocation) : LocationResult()
    data class Error(val error: LocationException) : LocationResult()
}

class LocationSubscription internal constructor(private val onRemove: () -> Unit) {
    private val removed = AtomicBoolean(false)

    fun remove() {
        if (removed.compareAndSet(false, true)) onRemove()
    }
}

internal fun LocationAccuracy.wire(): String = when (this) {
    LocationAccuracy.HIGH -> "high"
    LocationAccuracy.BALANCED -> "balanced"
    LocationAccuracy.LOW -> "low"
    LocationAccuracy.LOWEST -> "lowest"
}

internal fun locationError(code: String, message: String, detail: String?): LocationException {
    val mapped = when (code) {
        "permission_denied" -> LocationErrorCode.PERMISSION_DENIED
        "permission_restricted" -> LocationErrorCode.PERMISSION_RESTRICTED
        "location_services_disabled" -> LocationErrorCode.LOCATION_SERVICES_DISABLED
        "provider_unavailable" -> LocationErrorCode.PROVIDER_UNAVAILABLE
        "timeout" -> LocationErrorCode.TIMEOUT
        "location_unavailable" -> LocationErrorCode.LOCATION_UNAVAILABLE
        "invalid_configuration" -> LocationErrorCode.INVALID_CONFIGURATION
        "invalid_location" -> LocationErrorCode.INVALID_LOCATION
        "request_cancelled" -> LocationErrorCode.REQUEST_CANCELLED
        "sdk_disposed" -> LocationErrorCode.SDK_DISPOSED
        else -> LocationErrorCode.INTERNAL
    }
    return LocationException(mapped, message, detail)
}

internal fun isTerminal(code: LocationErrorCode): Boolean = when (code) {
    LocationErrorCode.PERMISSION_DENIED,
    LocationErrorCode.PERMISSION_RESTRICTED,
    LocationErrorCode.LOCATION_SERVICES_DISABLED,
    LocationErrorCode.PROVIDER_UNAVAILABLE,
    LocationErrorCode.SDK_DISPOSED,
    LocationErrorCode.REQUEST_CANCELLED,
    -> true
    else -> false
}
