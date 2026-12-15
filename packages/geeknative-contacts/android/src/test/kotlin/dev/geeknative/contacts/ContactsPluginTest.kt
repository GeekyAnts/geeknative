package dev.geeknative.contacts

import android.Manifest
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ContactsPluginTest {
    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(ContactsPlugin.invoke(context, "draft", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
    }

    @Test
    fun groupsAreUnavailable() = runBlocking {
        val body = JSONObject(ContactsPlugin.invoke(context, "get_groups", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("unavailable", body.getString("code"))
    }

    @Test
    fun readingWithoutPermissionIsDenied() = runBlocking {
        val body = JSONObject(ContactsPlugin.invoke(context, "get_all", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("permission_denied", body.getString("code"))
    }

    @Test
    fun badJsonIsInvalidPayload() = runBlocking {
        val body = JSONObject(ContactsPlugin.invoke(context, "delete", "{"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
    }

    @Test
    fun permissionReadIsAnEnvelope() = runBlocking {
        val body = JSONObject(ContactsPlugin.invoke(context, "get_permissions", "{}"))
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONObject("data")
        assertEquals("never", data.getString("expires"))
        assertTrue(data.has("granted"))
        assertTrue(data.has("status"))
        assertTrue(data.has("access_privileges"))
    }

    @Test
    fun createThenReadAContact() = runBlocking {
        Shadows.shadowOf(context as android.app.Application).grantPermissions(
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.WRITE_CONTACTS,
        )
        val created = JSONObject(
            ContactsPlugin.invoke(
                context,
                "create",
                """{"given_name":"Ada","family_name":"Lovelace","phones":[{"label":"mobile","number":"+15551212"}]}""",
            ),
        )
        assertTrue(created.toString(), created.getBoolean("ok"))
        val id = created.getJSONObject("data").getString("id")
        val phones = JSONObject(ContactsPlugin.invoke(context, "get_phones", """{"id":"$id"}"""))
        assertTrue(phones.toString(), phones.getBoolean("ok"))
        assertEquals("+15551212", phones.getJSONArray("data").getJSONObject(0).getString("number"))
        val name = JSONObject(ContactsPlugin.invoke(context, "get_given_name", """{"id":"$id"}"""))
        assertTrue(name.getBoolean("ok"))
        assertEquals("Ada", name.getString("data"))
    }
}
