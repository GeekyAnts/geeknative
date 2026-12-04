package com.geeknative.location

import android.content.Context
import androidx.activity.ComponentActivity
import org.json.JSONObject

/**
 * Foreground location plugin for Android.
 *
 * 1. Call [GeekNativeLocation.attach] in `MainActivity.onCreate` before the activity starts.
 * 2. Register [GeekNativeLocation.plugin] with `LogicSdk.registerPlugin(GeekNativeLocation.SDK_ID, ...)`.
 */
class GeekNativeLocation internal constructor(
    private val appContext: Context,
    private val provider: LocationFixProvider,
    private val permissions: () -> PermissionDriver,
) {
    fun getForegroundPermission(): LocationPermission =
        permissions().check(appContext)

    suspend fun requestForegroundPermissions(precise: Boolean = true): LocationPermission =
        permissions().request(appContext, precise)

    suspend fun getCurrentPosition(options: LocationOptions = LocationOptions()): GeoLocation =
        provider.getCurrent(options)

    suspend fun getLastKnownPosition(): GeoLocation? =
        provider.getLastKnown()

    internal suspend fun invokePlugin(method: String, payloadJson: String): String {
        return try {
            val payload = if (payloadJson.isBlank()) JSONObject() else JSONObject(payloadJson)
            when (method) {
                "getPermission" -> okEnvelope(getForegroundPermission().toJson())
                "requestPermission" -> {
                    val precise = payload.optBoolean("precise", true)
                    okEnvelope(requestForegroundPermissions(precise).toJson())
                }
                "getCurrentLocation" -> {
                    val options = LocationOptions(
                        accuracy = parseAccuracy(payload.optString("accuracy", "balanced")),
                        timeoutMs = payload.optLong("timeoutMs", 15_000L),
                        maximumAgeMs = payload.optLong("maximumAgeMs", 0L),
                        distanceInterval = payload.optDouble("distanceInterval", 0.0),
                    )
                    okEnvelope(getCurrentPosition(options).toJson())
                }
                "getLastKnownLocation" -> {
                    val fix = getLastKnownPosition()
                    okEnvelope(fix?.toJson())
                }
                else -> errEnvelope(
                    LocationErrorCode.INVALID_CONFIGURATION,
                    "Unknown location plugin method '$method'",
                )
            }
        } catch (error: LocationException) {
            errEnvelope(error.code, error.message ?: "location request failed", error.detail)
        } catch (error: Throwable) {
            errEnvelope(LocationErrorCode.INTERNAL, error.message ?: error.toString())
        }
    }

    companion object {
        const val SDK_ID = "location"

        @Volatile
        private var attachedPermissions: LocationPermissionManager? = null

        @Volatile
        private var current: GeekNativeLocation? = null

        /**
         * Registers the ActivityResult permission launcher. Call in `Activity.onCreate`
         * before `super.onCreate` completes the `STARTED` transition.
         */
        fun attach(activity: ComponentActivity) {
            attachedPermissions = LocationPermissionManager.register(activity)
        }

        fun create(context: Context): GeekNativeLocation {
            current?.let { return it }
            val app = context.applicationContext
            val instance = GeekNativeLocation(
                appContext = app,
                provider = AndroidLocationProvider(app),
                permissions = { attachedPermissions ?: FallbackPermissionDriver },
            )
            current = instance
            return instance
        }

        /**
         * Returns a host plugin handler compatible with `LogicSdk.registerPlugin("location", ...)`.
         */
        fun plugin(context: Context): suspend (String, String) -> String {
            val instance = create(context)
            return { method, payloadJson -> instance.invokePlugin(method, payloadJson) }
        }

        private object FallbackPermissionDriver : PermissionDriver {
            override fun check(context: Context): LocationPermission =
                LocationPermissionManager.fallbackCheck(context)

            override suspend fun request(context: Context, precise: Boolean): LocationPermission {
                val current = check(context)
                return if (current.granted && (!precise || current.accuracy == LocationPermissionAccuracy.PRECISE)) {
                    current.copy(status = "granted")
                } else {
                    LocationPermission(
                        status = "denied",
                        granted = false,
                        accuracy = LocationPermissionAccuracy.NONE,
                        canAskAgain = true,
                    )
                }
            }
        }
    }
}
