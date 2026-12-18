package dev.geeknative.localization

import android.app.Application
import android.os.LocaleList
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.Locale

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LocalizationHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()
    private val previous = Locale.getDefault()
    private val previousList = LocaleList.getDefault()

    @After
    fun restoreLocale() {
        Locale.setDefault(previous)
        LocaleList.setDefault(previousList)
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(LocalizationPlugin.invoke(context, "set_locale", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("set_locale"))
    }

    @Test
    fun localesUseSnakeCaseFields() = runBlocking {
        useLocale(Locale.US)
        val body = JSONObject(LocalizationPlugin.invoke(context, "get_locales", "not json"))
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONArray("data")
        assertTrue(data.length() >= 1)
        val first = data.getJSONObject(0)
        assertEquals("en-US", first.getString("language_tag"))
        assertEquals("en", first.getString("language_code"))
        assertTrue(first.isNull("language_script_code"))
        assertEquals("US", first.getString("region_code"))
        assertEquals("US", first.getString("language_region_code"))
        assertEquals("USD", first.getString("currency_code"))
        assertEquals("USD", first.getString("language_currency_code"))
        assertEquals("$", first.getString("currency_symbol"))
        assertEquals(".", first.getString("decimal_separator"))
        assertEquals(",", first.getString("digit_grouping_separator"))
        assertEquals("ltr", first.getString("text_direction"))
        assertEquals("us", first.getString("measurement_system"))
        assertEquals("fahrenheit", first.getString("temperature_unit"))
    }

    @Test
    fun measurementAndTemperatureKeywordsOverrideTheRegion() = runBlocking {
        val locale = Locale.Builder()
            .setLanguage("en")
            .setRegion("US")
            .setUnicodeLocaleKeyword("ms", "metric")
            .setUnicodeLocaleKeyword("mu", "celsius")
            .build()
        useLocale(locale)
        val body = JSONObject(LocalizationPlugin.invoke(context, "get_locales", "{}"))
        val first = body.getJSONArray("data").getJSONObject(0)
        assertEquals("metric", first.getString("measurement_system"))
        assertEquals("celsius", first.getString("temperature_unit"))
    }

    @Test
    fun ukMeasurementKeywordIsUk() = runBlocking {
        val locale = Locale.Builder()
            .setLanguage("en")
            .setRegion("US")
            .setUnicodeLocaleKeyword("ms", "uksystem")
            .build()
        useLocale(locale)
        val first = JSONObject(LocalizationPlugin.invoke(context, "get_locales", "{}"))
            .getJSONArray("data")
            .getJSONObject(0)
        assertEquals("uk", first.getString("measurement_system"))
    }

    @Test
    fun calendarsReturnOneEntry() = runBlocking {
        useLocale(Locale.US)
        val body = JSONObject(LocalizationPlugin.invoke(context, "get_calendars", "{}"))
        assertTrue(body.getBoolean("ok"))
        val data = body.getJSONArray("data")
        assertEquals(1, data.length())
        val calendar = data.getJSONObject(0)
        assertFalse(calendar.getString("calendar").isEmpty())
        assertFalse(calendar.getString("time_zone").isEmpty())
        assertTrue(calendar.has("uses_24hour_clock"))
        val weekday = calendar.getInt("first_weekday")
        assertTrue(weekday in 1..7)
    }

    private fun useLocale(locale: Locale) {
        Locale.setDefault(locale)
        LocaleList.setDefault(LocaleList(locale))
    }
}
