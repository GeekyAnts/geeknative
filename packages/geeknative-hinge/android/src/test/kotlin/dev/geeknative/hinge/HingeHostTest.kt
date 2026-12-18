package dev.geeknative.hinge

import android.app.Application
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
class HingeHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(HingePlugin.invoke(context, "fold", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("fold"))
    }

    @Test
    fun android11CanReportAHinge() = runBlocking {
        val available = JSONObject(HingePlugin.invoke(context, "is_available", "{}"))
        assertTrue(available.getBoolean("data"))
    }

    @Test
    @Config(sdk = [28])
    fun olderAndroidCannotReportAHinge() = runBlocking {
        val available = JSONObject(HingePlugin.invoke(context, "is_available", "{}"))
        assertFalse(available.getBoolean("data"))
        val hinge = JSONObject(HingePlugin.invoke(context, "get_hinge", "{}"))
        assertTrue(hinge.isNull("data"))
    }

    @Test
    fun anAngleBecomesAReadingAndAMissingAngleStaysNull() {
        val flat = HingePlugin.hingePayload(180f, "fully_open")
        assertEquals(180.0, flat!!.getDouble("angle"), 0.001)
        assertEquals("fully_open", flat.getString("status"))
        val closed = HingePlugin.hingePayload(0f, "unknown")
        assertEquals("unknown", closed!!.getString("status"))
        assertEquals(null, HingePlugin.hingePayload(null, "fully_open"))
        assertEquals("unknown", HingePlugin.statusName(null))
    }
}
