package dev.geeknative.haptic

import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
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
class HapticHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun enableVibrator() {
        shadowOf(vibrator()).setHasVibrator(true)
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() {
        val body = JSONObject(HapticPlugin.invoke(context, "buzz", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("buzz"))
    }

    @Test
    fun impactVibratesForEachStyle() {
        assertTrue(play("impact", """{"style":"light"}""").getBoolean("ok"))
        assertEquals(VibrationEffect.EFFECT_TICK, recordedEffect())
        assertTrue(play("impact", """{"style":"medium"}""").getBoolean("ok"))
        assertEquals(VibrationEffect.EFFECT_CLICK, recordedEffect())
        assertTrue(play("impact", """{"style":"heavy"}""").getBoolean("ok"))
        assertEquals(VibrationEffect.EFFECT_HEAVY_CLICK, recordedEffect())
    }

    @Test
    fun anUnknownImpactStyleDoesNotVibrate() {
        val before = shadowOf(vibrator()).effectId
        val body = play("impact", """{"style":"soft"}""")
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
        assertEquals("impact style must be light, medium, or heavy", body.getString("message"))
        assertEquals(before, shadowOf(vibrator()).effectId)
        assertNull(shadowOf(vibrator()).pattern)
    }

    @Test
    fun notificationVibratesForEachKind() {
        assertTrue(play("notification", """{"kind":"success"}""").getBoolean("ok"))
        assertEquals(VibrationEffect.EFFECT_DOUBLE_CLICK, recordedEffect())
        assertTrue(play("notification", """{"kind":"warning"}""").getBoolean("ok"))
        assertEquals(VibrationEffect.EFFECT_CLICK, recordedEffect())
        assertTrue(play("notification", """{"kind":"error"}""").getBoolean("ok"))
        assertEquals(VibrationEffect.EFFECT_HEAVY_CLICK, recordedEffect())
    }

    @Test
    fun anUnknownNotificationKindDoesNotVibrate() {
        val before = shadowOf(vibrator()).effectId
        val body = play("notification", """{"kind":"info"}""")
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
        assertEquals("notification kind must be success, warning, or error", body.getString("message"))
        assertEquals(before, shadowOf(vibrator()).effectId)
        assertNull(shadowOf(vibrator()).pattern)
    }

    @Test
    fun aPayloadThatIsNotJsonIsRejected() {
        val before = shadowOf(vibrator()).effectId
        val body = play("impact", "nope")
        assertFalse(body.getBoolean("ok"))
        assertEquals("invalid_payload", body.getString("code"))
        assertEquals(before, shadowOf(vibrator()).effectId)
        assertNull(shadowOf(vibrator()).pattern)
    }

    @Test
    fun selectionVibrates() {
        val body = play("selection", "{}")
        assertTrue(body.getBoolean("ok"))
        assertTrue(body.isNull("data"))
        assertEquals(VibrationEffect.EFFECT_TICK, recordedEffect())
    }

    @Test
    fun aDeviceWithoutAVibratorStillSucceeds() {
        shadowOf(vibrator()).setHasVibrator(false)
        val body = play("impact", """{"style":"heavy"}""")
        assertTrue(body.getBoolean("ok"))
        assertFalse(shadowOf(vibrator()).isVibrating)
        assertNull(shadowOf(vibrator()).pattern)
    }

    @Test
    @Config(sdk = [26])
    fun aNotificationOnOlderAndroidUsesAWaveform() {
        val body = play("notification", """{"kind":"error"}""")
        assertTrue(body.getBoolean("ok"))
        assertArrayEquals(longArrayOf(0, 40, 30, 40), shadowOf(vibrator()).pattern)
    }

    private fun play(method: String, payload: String): JSONObject {
        val body = JSONObject(HapticPlugin.invoke(context, method, payload))
        shadowOf(Looper.getMainLooper()).idle()
        return body
    }

    /** Android 31+ records a predefined pulse as one prebaked segment, not `effectId`. */
    private fun recordedEffect(): Int {
        val field = Class.forName("org.robolectric.shadows.ShadowVibrator")
            .getDeclaredField("vibrationEffectSegments")
        field.isAccessible = true
        val segment = (field.get(null) as List<*>).single()
        return segment!!.javaClass.getMethod("getEffectId").invoke(segment) as Int
    }

    private fun vibrator(): Vibrator {
        return if (Build.VERSION.SDK_INT >= 31) {
            context.getSystemService(VibratorManager::class.java).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
    }
}
