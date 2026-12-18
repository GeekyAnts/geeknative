package dev.geeknative.crypto

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CryptoHostTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(CryptoPlugin.invoke(context, "paste", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("paste"))
    }

    @Test
    fun digestStringOfHello() = runBlocking {
        val body = JSONObject(
            CryptoPlugin.invoke(
                context,
                "digest_string",
                """{"algorithm":"sha256","data":"hello","encoding":"hex"}""",
            ),
        )
        assertTrue(body.getBoolean("ok"))
        assertEquals(
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
            body.getString("data"),
        )
    }

    @Test
    fun md2IsUnavailable() = runBlocking {
        val body = JSONObject(
            CryptoPlugin.invoke(context, "digest_string", """{"algorithm":"md2","data":"hello"}"""),
        )
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
    }

    @Test
    fun randomUuidAndAesRoundTrip() = runBlocking {
        val uuid = JSONObject(CryptoPlugin.invoke(context, "random_uuid", "{}"))
        assertTrue(uuid.getString("data").matches(Regex("^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")))
        val key = JSONObject(CryptoPlugin.invoke(context, "generate_key", """{"size":256}""")).getJSONObject("data")
        val encrypted = JSONObject(
            CryptoPlugin.invoke(
                context,
                "aes_encrypt",
                JSONObject().put("plaintext", org.json.JSONArray(listOf(104, 101, 108, 108, 111))).put("key", key).toString(),
            ),
        )
        assertTrue(encrypted.getBoolean("ok"))
        val sealed = encrypted.getJSONObject("data")
        assertEquals(16, sealed.getJSONArray("tag").length())
        val decrypted = JSONObject(
            CryptoPlugin.invoke(
                context,
                "aes_decrypt",
                JSONObject().put("sealed", sealed).put("key", key).put("output", "bytes").toString(),
            ),
        )
        assertTrue(decrypted.getBoolean("ok"))
        val plain = decrypted.getJSONArray("data")
        assertEquals(5, plain.length())
        assertEquals(104, plain.getInt(0))
        assertEquals(111, plain.getInt(4))
    }
}
