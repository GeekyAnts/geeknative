package dev.geeknative.location

import android.Manifest
import android.app.Application
import android.location.Location
import android.location.LocationManager
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LocationHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun disableProviders() {
        val shadow = shadowOf(context.getSystemService(LocationManager::class.java))
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, false)
        shadow.setProviderEnabled(LocationManager.NETWORK_PROVIDER, false)
        shadow.setProviderEnabled(LocationManager.PASSIVE_PROVIDER, false)
        shadow.setLocationEnabled(false)
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(LocationPlugin.invoke(context, "watch", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("watch"))
    }

    @Test
    fun permissionIsGrantedForFineOrCoarse() = runBlocking {
        val denied = JSONObject(LocationPlugin.invoke(context, "get_permission", "{}"))
        assertEquals("denied", denied.getString("data"))

        shadowOf(context).grantPermissions(Manifest.permission.ACCESS_COARSE_LOCATION)
        val coarse = JSONObject(LocationPlugin.invoke(context, "request_permission", """{"precise":false}"""))
        assertEquals("granted", coarse.getString("data"))

        shadowOf(context).denyPermissions(Manifest.permission.ACCESS_COARSE_LOCATION)
        shadowOf(context).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        val fine = JSONObject(LocationPlugin.invoke(context, "get_permission", "{}"))
        assertEquals("granted", fine.getString("data"))
    }

    @Test
    fun currentLocationRequiresPermission() = runBlocking {
        val body = JSONObject(LocationPlugin.invoke(context, "get_current_location", """{"accuracy":"high"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("permission_denied", body.getString("code"))
    }

    @Test
    fun currentLocationNeedsAnEnabledProvider() = runBlocking {
        shadowOf(context).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        val body = JSONObject(LocationPlugin.invoke(context, "get_current_location", """{"accuracy":"balanced"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("location_unavailable", body.getString("code"))
    }

    @Test
    fun highAccuracyPrefersGpsAndACoarseRequestUsesTheNetwork() {
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
        shadow.setLocationEnabled(true)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        shadow.setProviderEnabled(LocationManager.NETWORK_PROVIDER, true)
        assertEquals(LocationManager.GPS_PROVIDER, LocationPlugin.chooseProvider(manager, high = true))
        assertEquals(LocationManager.NETWORK_PROVIDER, LocationPlugin.chooseProvider(manager, high = false))

        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, false)
        assertEquals(LocationManager.NETWORK_PROVIDER, LocationPlugin.chooseProvider(manager, high = true))

        shadow.setProviderEnabled(LocationManager.NETWORK_PROVIDER, false)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        assertEquals(LocationManager.GPS_PROVIDER, LocationPlugin.chooseProvider(manager, high = false))

        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, false)
        shadow.setLocationEnabled(false)
        assertNull(LocationPlugin.chooseProvider(manager, high = true))

        shadow.setLocationEnabled(true)
        shadow.setProviderEnabled(LocationManager.FUSED_PROVIDER, true)
        assertEquals(LocationManager.FUSED_PROVIDER, LocationPlugin.chooseProvider(manager, high = false))
        assertEquals(LocationManager.FUSED_PROVIDER, LocationPlugin.chooseProvider(manager, high = true))
    }

    @Test(timeout = 20000)
    fun currentLocationReturnsTheDeliveredFix() {
        shadowOf(context).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
        shadow.setLocationEnabled(true)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        val delivered = Location(LocationManager.GPS_PROVIDER).apply {
            latitude = 12.97
            longitude = 77.59
            accuracy = 8f
            time = 50
        }
        val job = CoroutineScope(Dispatchers.Default).async {
            LocationPlugin.invoke(context, "get_current_location", """{"accuracy":"high"}""")
        }
        val deadline = System.nanoTime() + 2_000_000_000L
        var listeners = shadow.getRequestLocationUpdateListeners()
        while (listeners.isEmpty() && System.nanoTime() < deadline) {
            Thread.sleep(10)
            listeners = shadow.getRequestLocationUpdateListeners()
        }
        assertFalse(listeners.isEmpty())
        listeners.forEach { it.onLocationChanged(delivered) }
        val body = JSONObject(runBlocking { withTimeout(2_000) { job.await() } })
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONObject("data")
        assertEquals(12.97, data.getDouble("latitude"), 0.0001)
        assertEquals(77.59, data.getDouble("longitude"), 0.0001)
        assertEquals(8.0, data.getDouble("accuracy"), 0.0001)
        assertTrue(data.has("name"))
    }

    @Test
    fun lastKnownReturnsTheNewestReadingAndClampsANegativeAccuracy() = runBlocking {
        assertTrue(JSONObject(LocationPlugin.invoke(context, "get_last_known_location", "{}")).isNull("data"))

        shadowOf(context).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        shadow.setProviderEnabled(LocationManager.NETWORK_PROVIDER, true)
        shadow.setLastKnownLocation(LocationManager.NETWORK_PROVIDER, reading(12.0, 77.0, 30f, time = 10))
        shadow.setLastKnownLocation(LocationManager.GPS_PROVIDER, reading(12.5, 77.5, -3f, time = 20))

        val data = JSONObject(LocationPlugin.invoke(context, "get_last_known_location", "{}")).getJSONObject("data")
        assertEquals(12.5, data.getDouble("latitude"), 0.0001)
        assertEquals(77.5, data.getDouble("longitude"), 0.0001)
        assertEquals(0.0, data.getDouble("accuracy"), 0.0001)
        assertTrue(data.has("name"))
    }

    @Test
    fun placeNameJoinsCityRegionAndCountry() {
        assertEquals(
            "Bengaluru, Karnataka, India",
            LocationPlugin.placeName("Bengaluru", "Karnataka", "India", "MG Road"),
        )
        assertEquals("MG Road", LocationPlugin.placeName(null, null, null, "MG Road"))
        assertNull(LocationPlugin.placeName("  ", null, null, null))
        assertEquals("Bengaluru, India", LocationPlugin.placeName("Bengaluru", "Bengaluru", "India", null))
    }

    private fun reading(latitude: Double, longitude: Double, accuracy: Float, time: Long): Location {
        return Location(LocationManager.GPS_PROVIDER).apply {
            this.latitude = latitude
            this.longitude = longitude
            this.accuracy = accuracy
            this.time = time
        }
    }
}
