package com.geeknative.location

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import org.json.JSONObject
/**
 * Foreground location for the app. Create one instance, [attach] it from `Activity.onCreate`,
 * then request permission and read a position. The shared Rust engine stays behind this type.
 */
class GeekNativeLocation internal constructor(
    private val client: LocationEngineClient,
    private val permissionCheck: () -> LocationPermission,
) {
    val isDisposed: Boolean get() = disposed
    private var disposed = false

    suspend fun requestForegroundPermissions(): LocationPermission {
        ensureActive()
        return client.requestPermission()
    }

    fun getForegroundPermission(): LocationPermission {
        ensureActive()
        val permission = permissionCheck()
        client.publishPermission(permission)
        return permission
    }

    suspend fun getCurrentPosition(options: LocationOptions = LocationOptions()): GeoLocation {
        ensureActive()
        return client.getCurrent(options)
    }

    suspend fun getLastKnownPosition(): GeoLocation? {
        ensureActive()
        return client.getLastKnown()
    }

    fun watchPosition(options: LocationOptions = LocationOptions(), listener: (LocationResult) -> Unit): LocationSubscription {
        ensureActive()
        return client.watch(options, listener)
    }

    fun updateConfig(options: LocationOptions) {
        ensureActive()
        client.updateConfig(options)
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        client.dispose()
        if (current === this) current = null
    }

    internal fun noteForeground(foreground: Boolean) {
        if (!disposed) client.onForeground(foreground)
    }

    private fun ensureActive() {
        if (disposed) throw LocationException(LocationErrorCode.SDK_DISPOSED, "SDK disposed")
    }

    companion object {
        private var current: GeekNativeLocation? = null
        private var permissions: LocationPermissionManager? = null
        private var callbacks: Application.ActivityLifecycleCallbacks? = null
        private var startedActivities = 0
        private val sink = AttachedSink()

        /**
         * Registers the permission launcher. Call this at the top of `Activity.onCreate`,
         * before the activity reaches the started state.
         */
        fun attach(activity: ComponentActivity) {
            permissions = LocationPermissionManager.register(activity, sink)
            if (callbacks == null) {
                val next = LifecycleCallbacks()
                callbacks = next
                activity.application.registerActivityLifecycleCallbacks(next)
            }
        }

        fun create(context: Context): GeekNativeLocation {
            current?.takeIf { !it.disposed }?.let { return it }
            val source = AndroidLocationProvider(context, sink)
            val client = LocationEngineClient(
                JnaLocationBridge(),
                source,
                DelegatingGateway { permissions ?: MissingPermissionGateway(sink) },
                device = object : DeviceReport {
                    override fun permission() = permissions?.snapshot()
                        ?: JSONObject().put("status", "denied").put("canAskAgain", true).put("precise", false)
                    override fun provider() = source.providerStatus()
                },
            )
            sink.client = client
            client.initialize()
            return GeekNativeLocation(client) { permissions?.check() ?: LocationPermission(false, LocationPermissionAccuracy.NONE, true) }
                .also { current = it }
        }

        private class AttachedSink : LocationSink {
            var client: LocationEngineClient? = null
            override fun onPermission(requestId: String, status: String, canAskAgain: Boolean, precise: Boolean) {
                client?.onPermission(requestId, status, canAskAgain, precise)
            }
            override fun onProviderStatus(status: String) {
                client?.onProviderStatus(status)
            }
            override fun onCurrent(requestId: String, generation: Long, location: GeoLocation?, code: String?, message: String?) {
                client?.onCurrent(requestId, generation, location, code, message)
            }
            override fun onUpdate(sessionId: String, generation: Long, location: GeoLocation) {
                client?.onUpdate(sessionId, generation, location)
            }
            override fun onFailed(requestId: String?, sessionId: String?, generation: Long, code: String, message: String) {
                client?.onFailed(requestId, sessionId, generation, code, message)
            }
            override fun onForeground(foreground: Boolean) {
                client?.onForeground(foreground)
            }
        }

        private class DelegatingGateway(private val current: () -> PermissionGateway) : PermissionGateway {
            override fun request(requestId: String, precise: Boolean) = current().request(requestId, precise)
        }

        private class MissingPermissionGateway(private val sink: LocationSink) : PermissionGateway {
            override fun request(requestId: String, precise: Boolean) {
                sink.onPermission(requestId, "denied", true, false)
            }
        }

        private class LifecycleCallbacks : Application.ActivityLifecycleCallbacks {
            override fun onActivityStarted(activity: Activity) {
                startedActivities += 1
                if (startedActivities == 1) current?.noteForeground(true)
            }

            override fun onActivityStopped(activity: Activity) {
                startedActivities -= 1
                if (startedActivities == 0) current?.noteForeground(false)
            }

            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
            override fun onActivityResumed(activity: Activity) = Unit
            override fun onActivityPaused(activity: Activity) = Unit
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
            override fun onActivityDestroyed(activity: Activity) = Unit
        }
    }
}
