package dev.geeknative.video

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class VideoHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun clear() {
        VideoSession.reset()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() {
        val body = JSONObject(VideoPlugin.invoke(context, "fly", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
    }

    @Test
    fun playNeedsASource() {
        val body = JSONObject(VideoPlugin.invoke(context, "play", "{}"))
        assertEquals("no_source", body.getString("code"))
        val status = JSONObject(VideoPlugin.invoke(context, "get_status", "{}")).getJSONObject("data")
        assertEquals("idle", status.getString("status"))
        assertEquals(1.0, status.getDouble("volume"), 0.0)
    }

    @Test
    fun replaceStoresAnHttpUriAsLoading() {
        assertNull(videoUri("clip.mp4"))
        assertEquals("https://example.com/a.mp4", videoUri("https://example.com/a.mp4"))
        val body = JSONObject(VideoPlugin.invoke(context, "replace", """{"uri":"https://example.com/a.mp4"}"""))
        assertTrue(body.getBoolean("ok"))
        val status = JSONObject(VideoPlugin.invoke(context, "get_status", "{}")).getJSONObject("data")
        assertEquals("loading", status.getString("status"))
        assertEquals("https://example.com/a.mp4", status.getString("uri"))
        assertFalse(status.getBoolean("playing"))
    }

    @Test
    fun controlsClampAndANullReplaceKeepsVolume() {
        assertTrue(JSONObject(VideoPlugin.invoke(context, "replace", """{"uri":"file:///tmp/a.mp4"}""")).getBoolean("ok"))
        VideoPlugin.invoke(context, "set_volume", """{"volume":2}""")
        VideoPlugin.invoke(context, "set_muted", """{"muted":true}""")
        VideoPlugin.invoke(context, "set_loop", """{"loop":true}""")
        VideoPlugin.invoke(context, "set_playback_rate", """{"rate":-4}""")
        VideoPlugin.invoke(context, "play", "{}")
        VideoPlugin.invoke(context, "seek_by", """{"seconds":3.5}""")
        var status = JSONObject(VideoPlugin.invoke(context, "get_status", "{}")).getJSONObject("data")
        assertEquals(1.0, status.getDouble("volume"), 0.0)
        assertTrue(status.getBoolean("muted"))
        assertTrue(status.getBoolean("loop"))
        assertEquals(0.0, status.getDouble("playback_rate"), 0.0)
        assertTrue(status.getBoolean("playing"))
        assertEquals(3.5, status.getDouble("current_time"), 0.0001)

        VideoSession.noteReady(10.0)
        VideoPlugin.invoke(context, "set_current_time", """{"seconds":40}""")
        status = JSONObject(VideoPlugin.invoke(context, "get_status", "{}")).getJSONObject("data")
        assertEquals("readyToPlay", status.getString("status"))
        assertEquals(10.0, status.getDouble("current_time"), 0.0001)
        assertEquals(10.0, status.getDouble("duration"), 0.0001)

        VideoPlugin.invoke(context, "replace", """{"uri":null}""")
        status = JSONObject(VideoPlugin.invoke(context, "get_status", "{}")).getJSONObject("data")
        assertEquals("idle", status.getString("status"))
        assertFalse(status.has("uri"))
        assertEquals(1.0, status.getDouble("volume"), 0.0)
        assertTrue(status.getBoolean("muted"))
        assertTrue(status.getBoolean("loop"))
    }

    @Test
    fun anErrorStopsPlayback() {
        VideoPlugin.invoke(context, "replace", """{"uri":"https://example.com/a.mp4"}""")
        VideoPlugin.invoke(context, "play", "{}")
        VideoSession.noteError("The video could not be played")
        val status = JSONObject(VideoPlugin.invoke(context, "get_status", "{}")).getJSONObject("data")
        assertEquals("error", status.getString("status"))
        assertFalse(status.getBoolean("playing"))
        assertEquals("The video could not be played", status.getString("error"))
    }

    @Test
    fun secondsMustBeANumber() {
        val body = JSONObject(VideoPlugin.invoke(context, "seek_by", "{}"))
        assertEquals("invalid_payload", body.getString("code"))
    }
}
