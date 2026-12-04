package com.geeknative.location

import android.content.Context
import android.location.Location
import android.location.LocationManager
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LocationSdkTest {
    @Test
    fun pluginRoundTripsPermissionAndCurrentLocation() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val sdk = GeekNativeLocation(
            appContext = context,
            provider = FakeProvider(
                fix = GeoLocation(
                    latitude = 12.9716,
                    longitude = 77.5946,
                    accuracy = 4.5,
                    timestamp = 1_700_000_000_000,
                    source = "gps",
                ),
            ),
            permissions = { FakePermissionDriver(granted = true) },
        )

        val perm = JSONObject(sdk.invokePlugin("requestPermission", """{"precise":true}"""))
        assertTrue(perm.getBoolean("ok"))
        assertTrue(perm.getJSONObject("data").getBoolean("granted"))
        assertEquals("granted", perm.getJSONObject("data").getString("status"))

        val current = JSONObject(
            sdk.invokePlugin(
                "getCurrentLocation",
                """{"accuracy":"high","timeoutMs":15000,"maximumAgeMs":0}""",
            ),
        )
        assertTrue(current.getBoolean("ok"))
        assertEquals(12.9716, current.getJSONObject("data").getDouble("latitude"), 0.0001)
        assertEquals(77.5946, current.getJSONObject("data").getDouble("longitude"), 0.0001)
    }

    @Test
    fun deniedPermissionReturnsDeniedStatus() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val sdk = GeekNativeLocation(
            appContext = context,
            provider = FakeProvider(fix = null),
            permissions = { FakePermissionDriver(granted = false) },
        )

        val perm = JSONObject(sdk.invokePlugin("requestPermission", """{"precise":true}"""))
        assertTrue(perm.getBoolean("ok"))
        assertFalse(perm.getJSONObject("data").getBoolean("granted"))
        assertEquals("denied", perm.getJSONObject("data").getString("status"))
    }

    @Test
    fun lastKnownLocationUsesTheProviderCache() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
        shadow.setLocationEnabled(true)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        shadow.setLastKnownLocation(
            LocationManager.GPS_PROVIDER,
            Location(LocationManager.GPS_PROVIDER).apply {
                latitude = 12.9
                longitude = 77.6
                accuracy = 4f
                time = 1_700_000_000_000
            },
        )
        val fix = AndroidLocationProvider(context).getLastKnown()
        assertEquals(12.9, fix?.latitude ?: 0.0, 0.0001)
    }

    @Test
    fun disabledProviderIsReportedAsEnvelopeError() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
        shadow.setLocationEnabled(false)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, false)
        shadow.setProviderEnabled(LocationManager.NETWORK_PROVIDER, false)

        val sdk = GeekNativeLocation(
            appContext = context,
            provider = AndroidLocationProvider(context),
            permissions = { FakePermissionDriver(granted = true) },
        )
        val res = JSONObject(sdk.invokePlugin("getLastKnownLocation", "{}"))
        assertFalse(res.getBoolean("ok"))
        assertEquals("location_services_disabled", res.getString("code"))
        assertNull(res.optJSONObject("data"))
    }
}

private class FakeProvider(private val fix: GeoLocation?) : LocationFixProvider {
    override suspend fun getCurrent(options: LocationOptions): GeoLocation =
        fix ?: throw LocationException(LocationErrorCode.LOCATION_UNAVAILABLE, "unavailable")

    override suspend fun getLastKnown(): GeoLocation? = fix
}

private class FakePermissionDriver(private val granted: Boolean) : PermissionDriver {
    override fun check(context: Context): LocationPermission = LocationPermission(
        status = if (granted) "granted" else "denied",
        granted = granted,
        accuracy = if (granted) LocationPermissionAccuracy.PRECISE else LocationPermissionAccuracy.NONE,
        canAskAgain = granted,
    )

    override suspend fun request(context: Context, precise: Boolean): LocationPermission = check(context)
}
