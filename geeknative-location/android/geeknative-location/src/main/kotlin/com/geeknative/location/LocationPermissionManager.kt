package com.geeknative.location

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.lang.ref.WeakReference
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

internal interface PermissionDriver {
    fun check(context: Context): LocationPermission
    suspend fun request(context: Context, precise: Boolean): LocationPermission
}

/**
 * Permission UI stays on the Activity that registered the launcher.
 * Call [LocationPermissionManager.register] from `Activity.onCreate`, before the activity is started.
 */
internal class LocationPermissionManager private constructor(
    activity: ComponentActivity,
) : PermissionDriver {
    private val activityRef = WeakReference(activity)
    private val mutex = Mutex()
    private var pending: CompletableDeferred<Map<String, Boolean>>? = null
    private var asked = false

    private val launcher = activity.registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { result ->
        pending?.complete(result)
        pending = null
    }

    override fun check(context: Context): LocationPermission {
        val host = activityRef.get()
        val target = host ?: context
        val fine = target.has(Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = target.has(Manifest.permission.ACCESS_COARSE_LOCATION)
        val granted = fine || coarse
        val canAskAgain = granted ||
            host == null ||
            !asked ||
            host.shouldShow(Manifest.permission.ACCESS_FINE_LOCATION) ||
            host.shouldShow(Manifest.permission.ACCESS_COARSE_LOCATION)
        return LocationPermission(
            status = if (granted) "granted" else if (asked) "denied" else "unknown",
            granted = granted,
            accuracy = when {
                fine -> LocationPermissionAccuracy.PRECISE
                coarse -> LocationPermissionAccuracy.APPROXIMATE
                else -> LocationPermissionAccuracy.NONE
            },
            canAskAgain = canAskAgain,
        )
    }

    override suspend fun request(context: Context, precise: Boolean): LocationPermission = mutex.withLock {
        val current = check(context)
        if (current.granted && (!precise || current.accuracy == LocationPermissionAccuracy.PRECISE)) {
            return current.copy(status = "granted")
        }
        val host = activityRef.get()
        if (host == null || host.isDestroyed) {
            return if (current.granted) {
                current.copy(status = "granted")
            } else {
                LocationPermission("denied", granted = false, accuracy = LocationPermissionAccuracy.NONE, canAskAgain = false)
            }
        }
        val deferred = CompletableDeferred<Map<String, Boolean>>()
        withContext(Dispatchers.Main.immediate) {
            pending = deferred
            asked = true
            launcher.launch(
                if (precise) {
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION,
                    )
                } else {
                    arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)
                },
            )
        }
        val result = deferred.await()
        val refreshedHost = activityRef.get()
        val fine = result[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            refreshedHost?.has(Manifest.permission.ACCESS_FINE_LOCATION) == true
        val coarse = result[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            refreshedHost?.has(Manifest.permission.ACCESS_COARSE_LOCATION) == true
        val granted = fine || coarse
        val canAskAgain = granted ||
            refreshedHost == null ||
            refreshedHost.shouldShow(Manifest.permission.ACCESS_FINE_LOCATION) ||
            refreshedHost.shouldShow(Manifest.permission.ACCESS_COARSE_LOCATION)
        LocationPermission(
            status = if (granted) "granted" else "denied",
            granted = granted,
            accuracy = when {
                fine -> LocationPermissionAccuracy.PRECISE
                coarse -> LocationPermissionAccuracy.APPROXIMATE
                else -> LocationPermissionAccuracy.NONE
            },
            canAskAgain = canAskAgain,
        )
    }

    companion object {
        fun register(activity: ComponentActivity): LocationPermissionManager =
            LocationPermissionManager(activity)

        fun fallbackCheck(context: Context): LocationPermission {
            val fine = context.has(Manifest.permission.ACCESS_FINE_LOCATION)
            val coarse = context.has(Manifest.permission.ACCESS_COARSE_LOCATION)
            val granted = fine || coarse
            return LocationPermission(
                status = if (granted) "granted" else "unknown",
                granted = granted,
                accuracy = when {
                    fine -> LocationPermissionAccuracy.PRECISE
                    coarse -> LocationPermissionAccuracy.APPROXIMATE
                    else -> LocationPermissionAccuracy.NONE
                },
                canAskAgain = true,
            )
        }
    }
}

private fun Context.has(permission: String): Boolean =
    ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

private fun ComponentActivity.shouldShow(permission: String): Boolean =
    ActivityCompat.shouldShowRequestPermissionRationale(this, permission)
