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

/**
 * Foreground fixes through [LocationManager]. No fused provider and no foreground service.
 * A later background release can add a foreground service behind the same [LocationSource] methods.
 */
internal class AndroidLocationProvider(
    context: Context,
    private val sink: LocationSink,
) : LocationSource {
    private val manager = context.applicationContext.getSystemService(LocationManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val current = HashMap<String, CancellationSignal?>()
    private val timeouts = HashMap<String, Runnable>()
    private val oneShotListeners = HashMap<String, MutableList<LocationListener>>()
    private var watchSession: String? = null
    private var watchGeneration = 0L
    private var listener: LocationListener? = null
    private var lastDelivered: Location? = null

    @SuppressLint("MissingPermission")
    override fun getCurrent(requestId: String, generation: Long, accuracy: String, timeoutMs: Long) {
        onMain {
            val cached = recentFix(timeoutMs)
            if (cached != null) {
                sink.onCurrent(requestId, generation, cached.toFix("cache"), null, null)
                return@onMain
            }
            val providers = providersFor(accuracy)
            if (providers.isEmpty()) {
                reportUnavailable(requestId, null, generation)
                return@onMain
            }
            val signal = if (Build.VERSION.SDK_INT >= 30) CancellationSignal() else null
            current[requestId] = signal
            armTimeout(requestId, null, generation, timeoutMs)
            val listeners = mutableListOf<LocationListener>()
            oneShotListeners[requestId] = listeners
            try {
                for (provider in providers) {
                    if (!current.containsKey(requestId)) break
                    val listener = object : LocationListener {
                        override fun onLocationChanged(location: Location) {
                            finishCurrent(requestId, generation, location)
                        }

                        @Deprecated("Legacy provider callback")
                        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                        override fun onProviderEnabled(provider: String) = Unit
                        override fun onProviderDisabled(provider: String) = Unit
                    }
                    listeners.add(listener)
                    manager.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper())
                    if (!current.containsKey(requestId)) {
                        manager.removeUpdates(listener)
                        break
                    }
                    if (Build.VERSION.SDK_INT >= 30) {
                        manager.getCurrentLocation(provider, signal, directExecutor) { location ->
                            if (location != null) finishCurrent(requestId, generation, location)
                        }
                    }
                }
            } catch (error: SecurityException) {
                finishCurrent(requestId, generation, null, "permission_denied", error.message ?: "location permission was denied")
            }
        }
    }

    @SuppressLint("MissingPermission")
    override fun getLastKnown(requestId: String, generation: Long) {
        onMain {
            if (!servicesEnabled()) {
                sink.onProviderStatus("disabled")
                sink.onCurrent(requestId, generation, null, "location_services_disabled", "location services are disabled")
                return@onMain
            }
            val location = try {
                listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
                    .mapNotNull { provider -> runCatching { manager.getLastKnownLocation(provider) }.getOrNull() }
                    .maxByOrNull { it.time }
            } catch (error: SecurityException) {
                sink.onCurrent(requestId, generation, null, "permission_denied", error.message ?: "location permission was denied")
                return@onMain
            }
            if (location == null) sink.onCurrent(requestId, generation, null, "location_unavailable", "location is unavailable")
            else sink.onCurrent(requestId, generation, location.toFix(location.provider), null, null)
        }
    }

    @SuppressLint("MissingPermission")
    override fun startUpdates(sessionId: String, generation: Long, accuracy: String, distanceInterval: Double, timeIntervalMs: Long) {
        onMain {
            stopListener()
            val provider = providerFor(accuracy)
            if (provider == null) {
                reportUnavailable(null, sessionId, generation)
                return@onMain
            }
            watchSession = sessionId
            watchGeneration = generation
            val next = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    if (watchSession == sessionId && watchGeneration == generation) {
                        sink.onUpdate(sessionId, generation, location.toFix(provider))
                    }
                }

                @Deprecated("Legacy provider callback")
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                override fun onProviderEnabled(provider: String) {
                    sink.onProviderStatus("available")
                }
                override fun onProviderDisabled(provider: String) {
                    sink.onProviderStatus("disabled")
                    sink.onFailed(null, sessionId, generation, "location_services_disabled", "location services are disabled")
                }
            }
            listener = next
            try {
                manager.requestLocationUpdates(provider, timeIntervalMs, distanceInterval.toFloat(), next, Looper.getMainLooper())
            } catch (error: SecurityException) {
                sink.onFailed(null, sessionId, generation, "permission_denied", error.message ?: "location permission was denied")
            }
        }
    }

    override fun stopUpdates(sessionId: String, generation: Long) {
        onMain {
            if (watchSession == sessionId || watchGeneration == generation) stopListener()
        }
    }

    override fun updateConfig(sessionId: String, generation: Long, accuracy: String, distanceInterval: Double, timeIntervalMs: Long) {
        startUpdates(sessionId, generation, accuracy, distanceInterval, timeIntervalMs)
    }

    override fun close() {
        onMain {
            current.keys.toList().forEach { requestId ->
                current.remove(requestId)?.cancel()
                timeouts.remove(requestId)?.let(main::removeCallbacks)
                removeOneShot(requestId)
            }
            stopListener()
        }
    }

    private fun finishCurrent(requestId: String, generation: Long, location: Location?, code: String? = null, message: String? = null) {
        if (!current.containsKey(requestId)) return
        current.remove(requestId)?.cancel()
        timeouts.remove(requestId)?.let(main::removeCallbacks)
        removeOneShot(requestId)
        when {
            location != null -> {
                lastDelivered = location
                sink.onCurrent(requestId, generation, location.toFix(location.provider), null, null)
            }
            code != null -> sink.onCurrent(requestId, generation, null, code, message)
            else -> sink.onCurrent(requestId, generation, null, "location_unavailable", "location is unavailable")
        }
    }

    private fun armTimeout(requestId: String, sessionId: String?, generation: Long, timeoutMs: Long) {
        if (timeoutMs <= 0) return
        val task = Runnable {
            if (!current.containsKey(requestId)) return@Runnable
            val cached = lastKnown() ?: lastDelivered
            if (cached != null) {
                finishCurrent(requestId, generation, cached)
            } else {
                current.remove(requestId)?.cancel()
                timeouts.remove(requestId)
                removeOneShot(requestId)
                sink.onFailed(requestId, sessionId, generation, "timeout", "location request timed out")
            }
        }
        timeouts[requestId] = task
        main.postDelayed(task, timeoutMs)
    }

    private fun reportUnavailable(requestId: String?, sessionId: String?, generation: Long) {
        val status = if (servicesEnabled()) "unavailable" else "disabled"
        sink.onProviderStatus(status)
        val code = if (status == "disabled") "location_services_disabled" else "provider_unavailable"
        val message = if (status == "disabled") "location services are disabled" else "location provider is unavailable"
        if (requestId != null) sink.onCurrent(requestId, generation, null, code, message)
        else sink.onFailed(null, sessionId, generation, code, message)
    }

    private fun providerFor(accuracy: String): String? = providersFor(accuracy).firstOrNull()

    private fun providersFor(accuracy: String): List<String> {
        val order = when (accuracy) {
            "high" -> listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
            "lowest" -> listOf(LocationManager.PASSIVE_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)
            else -> listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.PASSIVE_PROVIDER)
        }
        return order.filter { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) }
    }

    private fun recentFix(timeoutMs: Long): Location? {
        val maxAge = if (timeoutMs > 0) maxOf(timeoutMs, RECENT_FIX_MS) else RECENT_FIX_MS
        return listOfNotNull(lastKnown(), lastDelivered)
            .filter { it.time > 0 && System.currentTimeMillis() - it.time in 0..maxAge }
            .maxByOrNull { it.time }
    }

    internal fun providerStatus(): String = if (servicesEnabled()) "available" else "disabled"

    private fun lastKnown(): Location? =
        listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
            .mapNotNull { provider -> runCatching { manager.getLastKnownLocation(provider) }.getOrNull() }
            .maxByOrNull { it.time }

    private fun removeOneShot(requestId: String) {
        oneShotListeners.remove(requestId)?.forEach { listener ->
            runCatching { manager.removeUpdates(listener) }
        }
    }

    private fun servicesEnabled(): Boolean {
        if (Build.VERSION.SDK_INT >= 28) return manager.isLocationEnabled
        return runCatching { manager.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false) ||
            runCatching { manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)
    }

    private fun stopListener() {
        listener?.let { manager.removeUpdates(it) }
        listener = null
        watchSession = null
    }

    private fun onMain(body: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) body() else main.post(body)
    }

    private companion object {
        const val RECENT_FIX_MS = 120_000L
        val directExecutor = Executor { it.run() }
    }
}

internal fun Location.toFix(source: String?): GeoLocation = GeoLocation(
    latitude = latitude,
    longitude = longitude,
    accuracy = if (hasAccuracy()) accuracy.toDouble() else 0.0,
    altitude = if (hasAltitude()) altitude else null,
    altitudeAccuracy = if (Build.VERSION.SDK_INT >= 26 && hasVerticalAccuracy()) verticalAccuracyMeters.toDouble() else null,
    speed = if (hasSpeed()) speed.toDouble() else null,
    heading = if (hasBearing()) bearing.toDouble() else null,
    timestamp = if (time > 0) time else System.currentTimeMillis(),
    source = source,
)
