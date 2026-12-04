package com.geeknative.location

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import java.lang.ref.WeakReference
import org.json.JSONObject

/**
 * Permission UI stays on the Activity that registered the launcher.
 * Call [LocationPermissionManager.register] from `Activity.onCreate`, before the activity is started.
 */
internal class LocationPermissionManager private constructor(
    activity: ComponentActivity,
    private val sink: LocationSink,
) : PermissionGateway {
    private val activityRef = WeakReference(activity)
    private var requestId: String? = null
    private var asked = false
    private val launcher = activity.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val id = requestId ?: return@registerForActivityResult
        requestId = null
        val host = activityRef.get()
        val fine = result[Manifest.permission.ACCESS_FINE_LOCATION] == true || host?.has(Manifest.permission.ACCESS_FINE_LOCATION) == true
        val coarse = result[Manifest.permission.ACCESS_COARSE_LOCATION] == true || host?.has(Manifest.permission.ACCESS_COARSE_LOCATION) == true
        val canAskAgain = fine || coarse || host == null || host.shouldShow(Manifest.permission.ACCESS_FINE_LOCATION) || host.shouldShow(Manifest.permission.ACCESS_COARSE_LOCATION)
        sink.onPermission(
            requestId = id,
            status = if (fine || coarse) "granted" else "denied",
            canAskAgain = canAskAgain,
            precise = fine,
        )
    }

    override fun request(requestId: String, precise: Boolean) {
        val host = activityRef.get()
        if (host == null || host.isDestroyed) {
            sink.onPermission(requestId, "denied", false, false)
            return
        }
        this.requestId = requestId
        asked = true
        launcher.launch(
            if (precise) {
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
            } else {
                arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)
            },
        )
    }

    fun check(): LocationPermission {
        val host = activityRef.get() ?: return LocationPermission(false, LocationPermissionAccuracy.NONE, true)
        val fine = host.has(Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = host.has(Manifest.permission.ACCESS_COARSE_LOCATION)
        val canAskAgain = fine || coarse || host.shouldShow(Manifest.permission.ACCESS_FINE_LOCATION) || host.shouldShow(Manifest.permission.ACCESS_COARSE_LOCATION)
        return LocationPermission(
            granted = fine || coarse,
            accuracy = when {
                fine -> LocationPermissionAccuracy.PRECISE
                coarse -> LocationPermissionAccuracy.APPROXIMATE
                else -> LocationPermissionAccuracy.NONE
            },
            canAskAgain = canAskAgain,
        )
    }

    fun snapshot(): JSONObject {
        val permission = check()
        val canAskAgain = permission.granted || permission.canAskAgain || !asked
        return JSONObject()
            .put("status", if (permission.granted) "granted" else "denied")
            .put("canAskAgain", canAskAgain)
            .put("precise", permission.accuracy == LocationPermissionAccuracy.PRECISE)
    }

    private fun ComponentActivity.has(permission: String): Boolean =
        ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    private fun ComponentActivity.shouldShow(permission: String): Boolean =
        ActivityCompat.shouldShowRequestPermissionRationale(this, permission)

    companion object {
        fun register(activity: ComponentActivity, sink: LocationSink): LocationPermissionManager =
            LocationPermissionManager(activity, sink)
    }
}
