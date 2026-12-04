package com.geeknative.location

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

internal interface LocationFixProvider {
    suspend fun getCurrent(options: LocationOptions): GeoLocation
    suspend fun getLastKnown(): GeoLocation?
}

/**
 * Foreground fixes through [LocationManager]. No Google Play Services dependency.
 */
internal class AndroidLocationProvider(context: Context) : LocationFixProvider {
    private val manager = context.applicationContext.getSystemService(LocationManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var lastDelivered: Location? = null

    @SuppressLint("MissingPermission")
    override suspend fun getCurrent(options: LocationOptions): GeoLocation = withContext(Dispatchers.Main.immediate) {
        val cached = recentFix(options.maximumAgeMs)
        if (cached != null) return@withContext cached.toFix("cache")

        val providers = providersFor(options.accuracy)
        if (providers.isEmpty()) {
            throw unavailableError()
        }

        suspendCancellableCoroutine { cont ->
            val finished = AtomicBoolean(false)
            val signal = if (Build.VERSION.SDK_INT >= 30) CancellationSignal() else null
            val listeners = mutableListOf<LocationListener>()
            var timeoutRunnable: Runnable? = null

            fun cleanup() {
                signal?.cancel()
                timeoutRunnable?.let(main::removeCallbacks)
                listeners.forEach { listener ->
                    runCatching { manager.removeUpdates(listener) }
                }
                listeners.clear()
            }

            fun completeSuccess(location: Location) {
                if (!finished.compareAndSet(false, true)) return
                cleanup()
                lastDelivered = location
                cont.resume(location.toFix(location.provider))
            }

            fun completeError(error: LocationException) {
                if (!finished.compareAndSet(false, true)) return
                cleanup()
                cont.resumeWithException(error)
            }

            if (options.timeoutMs > 0) {
                val task = Runnable {
                    val fallback = recentFix(options.maximumAgeMs)
                    if (fallback != null) {
                        completeSuccess(fallback)
                    } else {
                        completeError(LocationException(LocationErrorCode.TIMEOUT, "location request timed out"))
                    }
                }
                timeoutRunnable = task
                main.postDelayed(task, options.timeoutMs)
            }

            cont.invokeOnCancellation {
                finished.set(true)
                cleanup()
            }

            try {
                for (provider in providers) {
                    if (finished.get()) break
                    val listener = object : LocationListener {
                        override fun onLocationChanged(location: Location) {
                            completeSuccess(location)
                        }

                        @Deprecated("Legacy provider callback")
                        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                        override fun onProviderEnabled(provider: String) = Unit
                        override fun onProviderDisabled(provider: String) = Unit
                    }
                    listeners += listener
                    manager.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper())
                    if (finished.get()) {
                        runCatching { manager.removeUpdates(listener) }
                        break
                    }
                    if (Build.VERSION.SDK_INT >= 30) {
                        manager.getCurrentLocation(provider, signal, directExecutor) { location ->
                            if (location != null) completeSuccess(location)
                        }
                    }
                }
            } catch (error: SecurityException) {
                completeError(
                    LocationException(
                        LocationErrorCode.PERMISSION_DENIED,
                        error.message ?: "location permission was denied",
                    ),
                )
            }
        }
    }

    @SuppressLint("MissingPermission")
    override suspend fun getLastKnown(): GeoLocation? = withContext(Dispatchers.Main.immediate) {
        if (!servicesEnabled()) {
            throw LocationException(LocationErrorCode.LOCATION_SERVICES_DISABLED, "location services are disabled")
        }
        val location = try {
            listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER,
            ).mapNotNull { provider ->
                runCatching { manager.getLastKnownLocation(provider) }.getOrNull()
            }.maxByOrNull { it.time }
        } catch (error: SecurityException) {
            throw LocationException(
                LocationErrorCode.PERMISSION_DENIED,
                error.message ?: "location permission was denied",
            )
        }
        (location ?: lastDelivered)?.let { it.toFix(it.provider) }
    }

    private fun unavailableError(): LocationException =
        if (servicesEnabled()) {
            LocationException(LocationErrorCode.PROVIDER_UNAVAILABLE, "location provider is unavailable")
        } else {
            LocationException(LocationErrorCode.LOCATION_SERVICES_DISABLED, "location services are disabled")
        }

    private fun providersFor(accuracy: LocationAccuracy): List<String> {
        val order = when (accuracy) {
            LocationAccuracy.HIGH -> listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER,
            )
            LocationAccuracy.LOWEST -> listOf(
                LocationManager.PASSIVE_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.GPS_PROVIDER,
            )
            else -> listOf(
                LocationManager.NETWORK_PROVIDER,
                LocationManager.GPS_PROVIDER,
                LocationManager.PASSIVE_PROVIDER,
            )
        }
        return order.filter { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
    }

    private fun recentFix(maximumAgeMs: Long): Location? {
        if (maximumAgeMs <= 0) return null
        val candidates = listOfNotNull(
            listOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER,
            ).mapNotNull { provider -> runCatching { manager.getLastKnownLocation(provider) }.getOrNull() }
                .maxByOrNull { it.time },
            lastDelivered,
        )
        return candidates
            .filter { it.time > 0 && System.currentTimeMillis() - it.time in 0..maximumAgeMs }
            .maxByOrNull { it.time }
    }

    private fun servicesEnabled(): Boolean {
        if (Build.VERSION.SDK_INT >= 28) return manager.isLocationEnabled
        return runCatching { manager.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false) ||
            runCatching { manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)
    }

    private companion object {
        val directExecutor = Executor { it.run() }
    }
}

internal fun Location.toFix(source: String?): GeoLocation = GeoLocation(
    latitude = latitude,
    longitude = longitude,
    accuracy = if (hasAccuracy() && accuracy >= 0f) accuracy.toDouble() else 0.0,
    altitude = if (hasAltitude()) altitude else null,
    altitudeAccuracy = if (Build.VERSION.SDK_INT >= 26 && hasVerticalAccuracy() && verticalAccuracyMeters >= 0f) {
        verticalAccuracyMeters.toDouble()
    } else {
        null
    },
    speed = if (hasSpeed() && speed >= 0f) speed.toDouble() else null,
    heading = if (hasBearing() && bearing >= 0f) bearing.toDouble() else null,
    timestamp = if (time > 0) time else System.currentTimeMillis(),
    source = source,
)
