package app.core.location

import android.location.Location
import android.location.LocationManager
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.supervisorScope
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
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
    fun currentLocationRoundTripReachesTheListener() = runBlocking {
        val bridge = LoopBridge()
        val source = FakeSource()
        val permissions = FakePermissions()
        val client = LocationEngineClient(bridge, source, permissions)
        source.sink = client
        permissions.sink = client
        client.initialize()
        val position = client.getCurrent(LocationOptions(accuracy = LocationAccuracy.HIGH))
        assertEquals(12.9, position.latitude, 0.0)
        assertEquals(listOf("getCurrent"), source.calls)
        assertTrue(bridge.inputs.any { it.contains("current_location_result") })
    }

    @Test
    fun aSecondWatchIsRejectedAndRemovalStopsUpdates() = runBlocking {
        val bridge = LoopBridge()
        val source = FakeSource()
        val client = LocationEngineClient(bridge, source, FakePermissions())
        source.sink = client
        client.initialize()
        val first = client.watch(LocationOptions()) { }
        var rejected = false
        try {
            client.watch(LocationOptions()) { }
        } catch (error: LocationException) {
            rejected = error.code == LocationErrorCode.INVALID_CONFIGURATION
        }
        assertTrue(rejected)
        first.remove()
        assertTrue(source.calls.contains("stop"))
    }

    @Test
    fun duplicateStartActionsRunOnce() {
        val source = FakeSource()
        val bridge = ScriptedBridge(
            actions = """[
              {"op":"startLocationUpdates","sessionId":"s","generation":1,"accuracy":"balanced","distanceInterval":0,"timeIntervalMs":0},
              {"op":"startLocationUpdates","sessionId":"s","generation":1,"accuracy":"balanced","distanceInterval":0,"timeIntervalMs":0}
            ]""",
            respondOnInitialize = true,
        )
        val client = LocationEngineClient(bridge, source, FakePermissions())
        client.initialize()
        assertEquals(listOf("start"), source.calls)
    }

    @Test
    fun disposeFailsAWaitingRequest() = runBlocking {
        val bridge = ScriptedBridge(actions = "[]")
        val client = LocationEngineClient(bridge, FakeSource(), FakePermissions())
        client.initialize()
        supervisorScope {
            val waiting = async(start = CoroutineStart.UNDISPATCHED) { client.getCurrent(LocationOptions()) }
            client.dispose()
            val error = runCatching { waiting.await() }.exceptionOrNull()
            assertTrue(error is LocationException)
            assertEquals(LocationErrorCode.SDK_DISPOSED, (error as LocationException).code)
        }
        val after = try {
            client.getCurrent(LocationOptions())
            null
        } catch (error: LocationException) {
            error
        }
        assertEquals(LocationErrorCode.SDK_DISPOSED, after?.code)
    }

    @Test
    fun lastKnownLocationUsesTheProviderCache() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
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
        val sink = RecordingSink()
        val provider = AndroidLocationProvider(context, sink)
        provider.getLastKnown("r1", 3)
        assertEquals(12.9, sink.location?.latitude)
        assertEquals(3L, sink.generation)
    }

    @Test
    fun disabledProviderIsReported() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val manager = context.getSystemService(LocationManager::class.java)
        val shadow = shadowOf(manager)
        shadow.setLocationEnabled(false)
        shadow.setProviderEnabled(LocationManager.GPS_PROVIDER, false)
        shadow.setProviderEnabled(LocationManager.NETWORK_PROVIDER, false)
        val sink = RecordingSink()
        AndroidLocationProvider(context, sink).getLastKnown("r1", 1)
        assertEquals("location_services_disabled", sink.code)
        assertNull(sink.location)
    }

    @Test
    fun rustEngineCorrelatesACurrentLocationRequest() {
        app.generated.locationReset()
        val denied = JSONArray(
            app.generated.locationHandle("""{"protocol":1,"kind":"initialize"}"""),
        )
        assertEquals(0, denied.length())
        val actions = JSONArray(
            app.generated.locationHandle(
                """{"protocol":1,"kind":"permission_changed","status":"granted","precise":true,"canAskAgain":true}""",
            ),
        )
        assertEquals("permission", actions.getJSONObject(0).getString("kind").ifEmpty { actions.getJSONObject(0).getString("op") })
        val request = JSONArray(
            app.generated.locationHandle(
                """{"protocol":1,"kind":"get_current_location","requestId":"r1","options":{"accuracy":"high"}}""",
            ),
        )
        assertEquals("getCurrentLocation", request.getJSONObject(0).getString("op"))
        val generation = request.getJSONObject(0).getLong("generation")
        val body = JSONObject()
            .put("protocol", 1)
            .put("kind", "current_location_result")
            .put("requestId", "r1")
            .put("generation", generation)
            .put(
                "location",
                JSONObject().put("latitude", 1.0).put("longitude", 2.0).put("accuracy", 3.0).put("timestamp", 10),
            )
        app.generated.locationHandle(body.toString())
        val events = JSONArray(app.generated.locationTakeEvents())
        val location = (0 until events.length()).map { events.getJSONObject(it) }.last { it.getString("kind") == "location" }
        assertEquals(1.0, location.getJSONObject("location").getDouble("latitude"), 0.0)
        app.generated.locationReset()
        app.generated.locationTakeEvents()
    }
}

private class LoopBridge : LocationBridge {
    val inputs = mutableListOf<String>()
    override fun handle(inputJson: String): String {
        inputs += inputJson
        val json = JSONObject(inputJson)
        val requestId = json.optString("requestId")
        return when (json.getString("kind")) {
            "get_current_location" ->
                """[{"op":"getCurrentLocation","requestId":"$requestId","generation":4,"accuracy":"high","timeoutMs":15000}]"""
            "start_tracking" ->
                """[{"op":"startLocationUpdates","sessionId":"s","generation":1,"accuracy":"balanced","distanceInterval":0,"timeIntervalMs":0}]"""
            "stop_tracking" ->
                """[{"op":"stopLocationUpdates","sessionId":"s","generation":1}]"""
            else -> "[]"
        }
    }

    override fun takeEvents(): String {
        val last = inputs.lastOrNull() ?: return "[]"
        val json = JSONObject(last)
        val requestId = json.optString("requestId")
        return when (json.getString("kind")) {
            "get_current_location" -> "[]"
            "current_location_result" -> """[{"kind":"location","requestId":"$requestId","location":{"latitude":12.9,"longitude":77.6,"accuracy":5,"timestamp":10}}]"""
            else -> "[]"
        }
    }

    override fun reset(): String = "[]"
}

private class ScriptedBridge(
    private val actions: String,
    private val events: String = "[]",
    private val respondOnInitialize: Boolean = false,
) : LocationBridge {
    override fun handle(inputJson: String): String {
        val kind = JSONObject(inputJson).getString("kind")
        return if (kind == "initialize" && respondOnInitialize) actions else if (kind == "initialize") "[]" else actions
    }
    override fun takeEvents(): String = events
    override fun reset(): String = "[]"
}

private class FakeSource : LocationSource {
    val calls = mutableListOf<String>()
    var sink: LocationSink? = null
    override fun getCurrent(requestId: String, generation: Long, accuracy: String, timeoutMs: Long) {
        calls += "getCurrent"
        sink?.onCurrent(
            requestId,
            generation,
            GeoLocation(12.9, 77.6, 5.0, timestamp = 10),
            null,
            null,
        )
    }
    override fun getLastKnown(requestId: String, generation: Long) = Unit
    override fun startUpdates(sessionId: String, generation: Long, accuracy: String, distanceInterval: Double, timeIntervalMs: Long) {
        calls += "start"
    }
    override fun stopUpdates(sessionId: String, generation: Long) {
        calls += "stop"
    }
    override fun updateConfig(sessionId: String, generation: Long, accuracy: String, distanceInterval: Double, timeIntervalMs: Long) = Unit
    override fun close() {
        calls += "close"
    }
}

private class FakePermissions : PermissionGateway {
    var sink: LocationSink? = null
    override fun request(requestId: String, precise: Boolean) {
        sink?.onPermission(requestId, "granted", true, precise)
    }
}

private class RecordingSink : LocationSink {
    var location: GeoLocation? = null
    var code: String? = null
    var generation = 0L
    override fun onPermission(requestId: String, status: String, canAskAgain: Boolean, precise: Boolean) = Unit
    override fun onProviderStatus(status: String) = Unit
    override fun onCurrent(requestId: String, generation: Long, location: GeoLocation?, code: String?, message: String?) {
        this.location = location
        this.code = code
        this.generation = generation
    }
    override fun onUpdate(sessionId: String, generation: Long, location: GeoLocation) = Unit
    override fun onFailed(requestId: String?, sessionId: String?, generation: Long, code: String, message: String) {
        this.code = code
    }
    override fun onForeground(foreground: Boolean) = Unit
}
