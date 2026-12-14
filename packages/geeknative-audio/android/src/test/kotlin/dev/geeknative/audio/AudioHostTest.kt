package dev.geeknative.audio

import android.Manifest
import android.app.Application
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
import org.robolectric.Shadows
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AudioHostTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(AudioPlugin.invoke(context, "paste", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("paste"))
    }

    @Test
    fun recordingPermissionEnvelope() = runBlocking {
        val before = JSONObject(AudioPlugin.invoke(context, "get_recording_permissions", "{}"))
        assertTrue(before.getBoolean("ok"))
        assertEquals("undetermined", before.getJSONObject("data").getString("status"))
        assertFalse(before.getJSONObject("data").getBoolean("granted"))
        Shadows.shadowOf(context as Application).grantPermissions(Manifest.permission.RECORD_AUDIO)
        val after = JSONObject(AudioPlugin.invoke(context, "get_recording_permissions", "{}"))
        assertEquals("granted", after.getJSONObject("data").getString("status"))
        assertTrue(after.getJSONObject("data").getBoolean("granted"))
        assertEquals("never", after.getJSONObject("data").getString("expires"))
    }

    @Test
    fun createReturnsAnIdAndRateZeroIsRejected() = runBlocking {
        val created = JSONObject(AudioPlugin.invoke(context, "create_audio_player", """{"options":{}}"""))
        assertTrue(created.getBoolean("ok"))
        val id = created.getJSONObject("data").getString("id")
        assertTrue(id.isNotEmpty())
        val rate = JSONObject(AudioPlugin.invoke(context, "player_set_playback_rate", """{"id":"$id","rate":0}"""))
        assertFalse(rate.getBoolean("ok"))
        assertEquals("invalid_argument", rate.getString("code"))
        val status = JSONObject(AudioPlugin.invoke(context, "player_get_status", """{"id":"$id"}"""))
        assertEquals(id, status.getJSONObject("data").getString("id"))
        assertFalse(status.getJSONObject("data").getBoolean("mute"))
    }

    @Test
    fun recordingBeforePrepareIsNotPrepared() = runBlocking {
        val created = JSONObject(AudioPlugin.invoke(context, "create_audio_recorder", "{}"))
        val id = created.getJSONObject("data").getString("id")
        val body = JSONObject(AudioPlugin.invoke(context, "recorder_record", """{"id":"$id"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("not_prepared", body.getString("code"))
    }

    @Test
    fun notificationPermissionOnRecentAndroidNeedsThePermission() = runBlocking {
        val denied = JSONObject(AudioPlugin.invoke(context, "request_notification_permissions", "{}"))
        assertTrue(denied.getBoolean("ok"))
        assertEquals("denied", denied.getJSONObject("data").getString("status"))
        Shadows.shadowOf(context as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        val granted = JSONObject(AudioPlugin.invoke(context, "request_notification_permissions", "{}"))
        assertEquals("granted", granted.getJSONObject("data").getString("status"))
    }
}
