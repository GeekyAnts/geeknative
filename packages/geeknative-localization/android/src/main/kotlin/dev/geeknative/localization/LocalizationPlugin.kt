package dev.geeknative.localization

import android.content.Context
import android.icu.util.LocaleData
import android.icu.util.ULocale
import android.os.Build
import android.os.LocaleList
import android.text.TextUtils
import android.text.format.DateFormat
import android.util.LayoutDirection
import org.json.JSONArray
import org.json.JSONObject
import java.text.DecimalFormatSymbols
import java.util.Calendar
import java.util.Currency
import java.util.Locale

/**
 * Host plugin for `geeknative_localization`. One `invoke` entry, same JSON envelope as a native module.
 */
object LocalizationPlugin {
    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        return try {
            when (method) {
                "get_locales" -> ok(locales())
                "get_calendars" -> ok(calendars(context))
                else -> err("method_not_found", "Unknown localization method '$method'")
            }
        } catch (error: Exception) {
            err("unavailable", error.message ?: "Locale settings are unavailable")
        }
    }

    private fun locales(): JSONArray {
        val list = LocaleList.getDefault()
        val array = JSONArray()
        for (index in 0 until list.size()) {
            val locale = list[index] ?: continue
            try {
                array.put(localeObject(locale))
            } catch (_: Exception) {
                // Skip a locale the runtime cannot describe.
            }
        }
        if (array.length() == 0) array.put(localeObject(Locale.getDefault()))
        return array
    }

    private fun localeObject(locale: Locale): JSONObject {
        val symbols = DecimalFormatSymbols.getInstance(locale)
        val currency = currencyProperties(locale)
        return JSONObject()
            .put("language_tag", locale.toLanguageTag())
            .put("language_code", jsonString(locale.language.ifEmpty { null }))
            .put("language_script_code", jsonString(locale.script.ifEmpty { null }))
            .put("region_code", jsonString(regionCode(locale)))
            .put("language_region_code", jsonString(countryCode(locale)))
            .put("currency_code", copyOrNull(currency, "currency_code"))
            .put("currency_symbol", copyOrNull(currency, "currency_symbol"))
            .put("language_currency_code", copyOrNull(currency, "language_currency_code"))
            .put("language_currency_symbol", copyOrNull(currency, "language_currency_symbol"))
            .put("decimal_separator", symbols.decimalSeparator.toString())
            .put("digit_grouping_separator", symbols.groupingSeparator.toString())
            .put(
                "text_direction",
                if (TextUtils.getLayoutDirectionFromLocale(locale) == LayoutDirection.RTL) "rtl" else "ltr",
            )
            .put("measurement_system", jsonString(measurementSystem(locale)))
            .put("temperature_unit", jsonString(temperatureUnit(locale)))
    }

    private fun currencyProperties(locale: Locale): JSONObject {
        return try {
            val currency = Currency.getInstance(locale)
            JSONObject()
                .put("currency_code", currency.currencyCode)
                .put("currency_symbol", currency.getSymbol(locale))
                .put("language_currency_code", currency.currencyCode)
                .put("language_currency_symbol", currency.getSymbol(locale))
        } catch (_: Exception) {
            JSONObject()
                .put("currency_code", JSONObject.NULL)
                .put("currency_symbol", JSONObject.NULL)
                .put("language_currency_code", JSONObject.NULL)
                .put("language_currency_symbol", JSONObject.NULL)
        }
    }

    private fun calendars(context: Context): JSONArray {
        val calendar = Calendar.getInstance()
        return JSONArray().put(
            JSONObject()
                .put("calendar", calendarType())
                .put("time_zone", calendar.timeZone.id)
                .put("uses_24hour_clock", DateFormat.is24HourFormat(context))
                .put("first_weekday", calendar.firstDayOfWeek),
        )
    }

    private fun calendarType(): String {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Calendar.getInstance().calendarType
        } else {
            "gregory"
        }
    }
}

private val USES_IMPERIAL = listOf("US", "LR", "MM")

// https://wisevoter.com/country-rankings/countries-that-use-fahrenheit/
private val USES_FAHRENHEIT = listOf(
    "AG", "BZ", "VG", "FM", "MH", "MS", "KN", "BS", "CY", "TC", "US", "LR", "PW", "KY",
)

private fun countryCode(locale: Locale): String? {
    val country = locale.country
    return if (country.isEmpty()) null else country
}

private fun systemProperty(key: String): String {
    return try {
        val systemProperties = Class.forName("android.os.SystemProperties")
        val get = systemProperties.getMethod("get", String::class.java)
        get.invoke(null, key) as? String ?: ""
    } catch (_: Exception) {
        ""
    }
}

private fun regionCode(locale: Locale): String? {
    val miuiRegion = systemProperty("ro.miui.region")
    return miuiRegion.ifEmpty { countryCode(locale) }
}

private fun measurementSystem(locale: Locale): String? {
    when (locale.getUnicodeLocaleType("ms")) {
        "metric" -> return "metric"
        "uksystem" -> return "uk"
        "ussystem" -> return "us"
    }
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        when (LocaleData.getMeasurementSystem(ULocale.forLocale(locale))) {
            LocaleData.MeasurementSystem.SI -> "metric"
            LocaleData.MeasurementSystem.UK -> "uk"
            LocaleData.MeasurementSystem.US -> "us"
            else -> "metric"
        }
    } else {
        val region = regionCode(locale)
        when {
            region == "uk" -> "uk"
            USES_IMPERIAL.contains(region) -> "us"
            else -> "metric"
        }
    }
}

private fun temperatureUnit(locale: Locale): String? {
    when (locale.getUnicodeLocaleType("mu")) {
        "celsius" -> return "celsius"
        // BCP 47 limits a keyword value to 8 characters, so "fahrenheit" is stored as "fahrenhe".
        "fahrenhe" -> return "fahrenheit"
    }
    val country = regionCode(locale) ?: return null
    return if (USES_FAHRENHEIT.contains(country)) "fahrenheit" else "celsius"
}

private fun jsonString(value: String?): Any = value ?: JSONObject.NULL

private fun copyOrNull(source: JSONObject, key: String): Any {
    return if (source.isNull(key)) JSONObject.NULL else source.get(key)
}

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
