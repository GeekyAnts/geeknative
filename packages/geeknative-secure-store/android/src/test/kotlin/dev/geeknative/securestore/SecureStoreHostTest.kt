package dev.geeknative.securestore

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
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
class SecureStoreHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun setUp() {
        SecureStorePlugin.storeOverride = MemoryItemStore()
    }

    @After
    fun tearDown() {
        SecureStorePlugin.storeOverride = null
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = call("wipe", "{}")
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("wipe"))
    }

    @Test
    fun badPayloadIsAnErrorEnvelope() = runBlocking {
        val body = call("get_item", "{")
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_argument", body.getString("code"))
    }

    @Test
    fun setGetOverwriteAndDeleteRoundTrip() = runBlocking {
        assertTrue(call("is_available", "{}").getBoolean("data"))
        val biometric = call("can_use_biometric_authentication", "{}")
        assertTrue(biometric.getBoolean("ok"))
        biometric.getBoolean("data")
        assertTrue(call("get_item", json("key" to "token")).isNull("data"))

        assertTrue(call("set_item", json("key" to "token", "value" to "one")).getBoolean("ok"))
        assertEquals("one", call("get_item", json("key" to "token")).getString("data"))

        assertTrue(call("set_item", json("key" to "token", "value" to "two")).getBoolean("ok"))
        assertEquals("two", call("get_item", json("key" to "token")).getString("data"))

        assertTrue(call("delete_item", json("key" to "token")).getBoolean("ok"))
        assertTrue(call("get_item", json("key" to "token")).isNull("data"))
    }

    @Test
    fun servicesDoNotShareAValue() = runBlocking {
        assertTrue(call("set_item", json("key" to "token", "value" to "alpha", "keychain_service" to "one")).getBoolean("ok"))
        assertTrue(call("get_item", json("key" to "token", "keychain_service" to "two")).isNull("data"))
        assertEquals("alpha", call("get_item", json("key" to "token", "keychain_service" to "one")).getString("data"))
    }

    @Test
    fun requireAuthenticationIsUnavailable() = runBlocking {
        val body = call(
            "set_item",
            json("key" to "token", "value" to "secret", "require_authentication" to true),
        )
        assertFalse(body.getBoolean("ok"))
        assertEquals("authentication_unavailable", body.getString("code"))
        assertTrue(call("get_item", json("key" to "token")).isNull("data"))
    }

    private suspend fun call(method: String, payload: String): JSONObject =
        JSONObject(SecureStorePlugin.invoke(context, method, payload))

    private fun json(vararg pairs: Pair<String, Any>): String {
        val body = JSONObject()
        pairs.forEach { (key, value) -> body.put(key, value) }
        return body.toString()
    }
}

private class MemoryItemStore : ItemStore {
    private val values = mutableMapOf<Pair<String, String>, String>()

    override fun read(service: String, key: String): String? = values[service to key]

    override fun write(service: String, key: String, value: String) {
        values[service to key] = value
    }

    override fun remove(service: String, key: String) {
        values.remove(service to key)
    }
}
