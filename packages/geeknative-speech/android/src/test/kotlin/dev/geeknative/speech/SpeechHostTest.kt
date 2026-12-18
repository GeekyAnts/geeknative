package dev.geeknative.speech

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SpeechHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @After
    fun shutdown() {
        SpeechEngine.reset()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() {
        val body = JSONObject(SpeechPlugin.invoke(context, "sing", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("sing"))
    }

    @Test
    fun pauseAndResumeAreUnavailable() {
        val pause = JSONObject(SpeechPlugin.invoke(context, "pause", "{}"))
        assertEquals("unavailable", pause.getString("code"))
        val resume = JSONObject(SpeechPlugin.invoke(context, "resume", "{}"))
        assertEquals("unavailable", resume.getString("code"))
        assertTrue(resume.getString("message").contains("Android"))
    }

    @Test
    fun speakNeedsText() {
        val body = JSONObject(SpeechPlugin.invoke(context, "speak", "{}"))
        assertEquals("invalid_payload", body.getString("code"))
    }

    @Test
    fun speakRejectsTextPastThePlatformLimit() {
        val text = "a".repeat(4001)
        val body = JSONObject(SpeechPlugin.invoke(context, "speak", """{"text":"$text"}"""))
        assertFalse(body.getBoolean("ok"))
        assertEquals("input_too_long", body.getString("code"))
        assertTrue(body.getString("message").contains("4000"))
    }

    @Test
    fun stopAndSpeakingWorkBeforeTheEngineStarts() {
        assertEquals(false, JSONObject(SpeechPlugin.invoke(context, "is_speaking", "{}")).getBoolean("data"))
        assertTrue(JSONObject(SpeechPlugin.invoke(context, "stop", "{}")).getBoolean("ok"))
    }

    @Test
    fun aShortUtteranceIsAcceptedOrTheEngineIsMissing() {
        val body = JSONObject(SpeechPlugin.invoke(context, "speak", """{"text":"Hi","pitch":1.0,"rate":1.0,"volume":0.4}"""))
        if (body.getBoolean("ok")) {
            assertTrue(body.isNull("data"))
        } else {
            assertEquals("speech_unavailable", body.getString("code"))
        }
    }
}
