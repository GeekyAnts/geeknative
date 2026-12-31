package dev.geeknative.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Looper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.Locale
import kotlin.coroutines.resume

/**
 * Host plugin for `geeknative_location`. One `invoke` entry, same JSON envelope as a native module.
 */
object LocationPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return when (method) {
            "request_permission" -> ok(requestPermission(context, payloadJson))
            "get_permission" -> ok(permission(context))
            "get_current_location" -> current(context, payloadJson)
            "get_last_known_location" -> ok(lastKnown(context))
            else -> err("method_not_found", "Unknown location method '$method'")
        }
    }

    private fun permission(context: Context): String {
        val fine = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        return if (fine || coarse) "granted" else "denied"
    }

    private suspend fun requestPermission(context: Context, payloadJson: String): String {
        if (permission(context) == "granted") return "granted"
        val precise = !payloadJson.contains("\"precise\":false")
        val permissions = if (precise) {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        } else {
            arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        RuntimePermission.ask(context, permissions)
        return permission(context)
    }

    @SuppressLint("MissingPermission")
    private suspend fun current(context: Context, payloadJson: String): String {
        if (permission(context) != "granted") return err("permission_denied", "location permission was denied")
        val manager = context.getSystemService(LocationManager::class.java)
        val high = payloadJson.contains("\"high\"")
        val provider = chooseProvider(manager, high)
            ?: return err("location_unavailable", "No location provider is enabled")
        val location = suspendCancellableCoroutine { continuation ->
            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    manager.removeUpdates(this)
                    if (continuation.isActive) continuation.resume(location)
                }
            }
            continuation.invokeOnCancellation { manager.removeUpdates(listener) }
            manager.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper())
        }
        return ok(namedFix(context, location))
    }

    @SuppressLint("MissingPermission")
    private suspend fun lastKnown(context: Context): JSONObject? {
        if (permission(context) != "granted") return null
        val manager = context.getSystemService(LocationManager::class.java)
        val location = knownProviders()
            .mapNotNull { provider -> runCatching { manager.getLastKnownLocation(provider) }.getOrNull() }
            .maxByOrNull { it.time }
        return location?.let { namedFix(context, it) }
    }

    internal fun chooseProvider(manager: LocationManager, high: Boolean): String? {
        val fused = if (Build.VERSION.SDK_INT >= 31) LocationManager.FUSED_PROVIDER else null
        val preferred = if (high) {
            listOfNotNull(LocationManager.GPS_PROVIDER, fused, LocationManager.NETWORK_PROVIDER)
        } else {
            listOfNotNull(fused, LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
        }
        preferred.firstOrNull { enabled(manager, it) }?.let { return it }
        runCatching { manager.getProviders(true) }.getOrNull()
            ?.firstOrNull { it != LocationManager.PASSIVE_PROVIDER }
            ?.let { return it }
        // Some phones keep the location switch on while gps and network both report disabled.
        // The fused provider is still the one that can return a fix.
        val servicesOn = Build.VERSION.SDK_INT >= 28 &&
            runCatching { manager.isLocationEnabled }.getOrDefault(false)
        return if (servicesOn) fused ?: LocationManager.GPS_PROVIDER else null
    }

    private fun knownProviders(): List<String> {
        val fused = if (Build.VERSION.SDK_INT >= 31) LocationManager.FUSED_PROVIDER else null
        return listOfNotNull(
            fused,
            LocationManager.GPS_PROVIDER,
            LocationManager.NETWORK_PROVIDER,
            LocationManager.PASSIVE_PROVIDER,
        )
    }

    private fun enabled(manager: LocationManager, provider: String): Boolean {
        return runCatching { manager.isProviderEnabled(provider) }.getOrDefault(false)
    }

    private suspend fun namedFix(context: Context, location: Location): JSONObject {
        val json = fix(location)
        val name = reverseGeocode(context, location.latitude, location.longitude)
        json.put("name", name ?: JSONObject.NULL)
        return json
    }

    private suspend fun reverseGeocode(context: Context, latitude: Double, longitude: Double): String? {
        if (!Geocoder.isPresent()) return null
        val geocoder = Geocoder(context, Locale.getDefault())
        val address = withTimeoutOrNull(5_000) {
            runCatching {
                if (Build.VERSION.SDK_INT >= 33) {
                    suspendCancellableCoroutine { continuation ->
                        geocoder.getFromLocation(latitude, longitude, 1) { results ->
                            if (continuation.isActive) continuation.resume(results.firstOrNull())
                        }
                    }
                } else {
                    withContext(Dispatchers.IO) {
                        @Suppress("DEPRECATION")
                        geocoder.getFromLocation(latitude, longitude, 1)?.firstOrNull()
                    }
                }
            }.getOrNull()
        }
        return address?.let(::placeName)
    }

    internal fun placeName(address: Address): String? {
        return placeName(
            locality = address.locality ?: address.subLocality ?: address.featureName,
            region = address.adminArea,
            country = address.countryName,
            fallback = address.getAddressLine(0) ?: address.featureName,
        )
    }

    internal fun placeName(locality: String?, region: String?, country: String?, fallback: String?): String? {
        val parts = mutableListOf<String>()
        for (value in listOf(locality, region, country, fallback)) {
            val trimmed = value?.trim().orEmpty()
            if (trimmed.isEmpty() || parts.contains(trimmed)) continue
            parts.add(trimmed)
            if (parts.size == 3) break
        }
        return parts.takeIf { it.isNotEmpty() }?.joinToString(", ")
    }

    private fun fix(location: Location): JSONObject = JSONObject()
        .put("latitude", location.latitude)
        .put("longitude", location.longitude)
        .put("accuracy", location.accuracy.toDouble().coerceAtLeast(0.0))

    private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

    private fun err(code: String, message: String): String =
        JSONObject().put("ok", false).put("code", code).put("message", message).toString()
}
