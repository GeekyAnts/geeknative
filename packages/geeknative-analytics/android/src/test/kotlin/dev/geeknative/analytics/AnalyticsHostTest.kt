package dev.geeknative.analytics

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AnalyticsHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun reset() {
        AnalyticsPlugin.resetProviders()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() {
        val body = JSONObject(AnalyticsPlugin.invoke(context, "buzz", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("buzz"))
    }

    @Test
    fun anEmptyProviderListReturnsNotConfigured() {
        val body = JSONObject(AnalyticsPlugin.invoke(context, "track", """{"name":"purchase","params":{}}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("not_configured", body.getString("code"))
    }

    @Test
    fun aPayloadThatIsNotJsonIsRejected() {
        val body = JSONObject(AnalyticsPlugin.invoke(context, "track", "nope"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
        assertEquals("Analytics payload is not JSON", body.getString("message"))
    }

    @Test
    fun trackAndScreenFanOutToEveryProvider() {
        val first = RecordingProvider()
        val second = RecordingProvider()
        AnalyticsPlugin.use(first)
        AnalyticsPlugin.use(second)
        val tracked = JSONObject(AnalyticsPlugin.invoke(context, "track", """{"name":"purchase","params":{"item":"mug","ok":true}}"""))
        assertTrue(tracked.getBoolean("ok"))
        AnalyticsPlugin.invoke(context, "screen", """{"name":"Home","params":{}}""")
        for (provider in listOf(first, second)) {
            assertEquals(2, provider.events.size)
            assertEquals("track", provider.events[0].method)
            assertEquals("purchase", provider.events[0].name)
            assertEquals(AnalyticsValue.Text("mug"), provider.events[0].params["item"])
            assertEquals(AnalyticsValue.Bool(true), provider.events[0].params["ok"])
            assertEquals("screen", provider.events[1].method)
            assertEquals("Home", provider.events[1].name)
        }
    }

    @Test
    fun eventsAreDroppedWhileCollectionIsDisabled() {
        val provider = RecordingProvider()
        AnalyticsPlugin.use(provider)
        AnalyticsPlugin.invoke(context, "set_collection_enabled", """{"enabled":false}""")
        val dropped = JSONObject(AnalyticsPlugin.invoke(context, "track", """{"name":"purchase","params":{}}"""))
        assertTrue(dropped.getBoolean("ok"))
        assertEquals(listOf("setCollectionEnabled"), provider.events.map { it.method })
    }

    @Test
    fun screenMapsToScreenView() {
        val client = RecordingClient()
        val provider = GoogleAnalyticsProvider(client)
        provider.screen("Home", mapOf("from" to AnalyticsValue.Text("tab")))
        assertEquals(1, client.events.size)
        assertEquals("screen_view", client.events[0].first)
        assertEquals(AnalyticsValue.Text("Home"), client.events[0].second["screen_name"])
        assertEquals(AnalyticsValue.Text("tab"), client.events[0].second["from"])
    }
}

private data class RecordedEvent(
    val method: String,
    val name: String = "",
    val params: Map<String, AnalyticsValue> = emptyMap(),
)

private class RecordingProvider : AnalyticsProvider {
    val events = mutableListOf<RecordedEvent>()

    override fun track(name: String, params: Map<String, AnalyticsValue>) {
        events.add(RecordedEvent("track", name, params))
    }

    override fun screen(name: String, params: Map<String, AnalyticsValue>) {
        events.add(RecordedEvent("screen", name, params))
    }

    override fun identify(userId: String?) {
        events.add(RecordedEvent("identify"))
    }

    override fun setUserProperty(name: String, value: AnalyticsValue) {
        events.add(RecordedEvent("setUserProperty"))
    }

    override fun reset() {
        events.add(RecordedEvent("reset"))
    }

    override fun setCollectionEnabled(enabled: Boolean) {
        events.add(RecordedEvent("setCollectionEnabled"))
    }
}

private class RecordingClient : GoogleAnalyticsClient {
    val events = mutableListOf<Pair<String, Map<String, AnalyticsValue>>>()

    override fun logEvent(name: String, params: Map<String, AnalyticsValue>) {
        events.add(name to params)
    }

    override fun setUserId(userId: String?) = Unit

    override fun setUserProperty(name: String, value: AnalyticsValue) = Unit

    override fun reset() = Unit

    override fun setCollectionEnabled(enabled: Boolean) = Unit
}
