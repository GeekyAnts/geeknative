/**
 * Host plugin for `geeknative_localization`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: no navigator, so locales fall back to Intl or `en-US`.
 * This mirrors expo-localization. Currency and measurement stay null on the web.
 * @param {string} method
 * @param {string} _payloadJson
 * @returns {Promise<string>}
 */
export async function localizationPlugin(method, _payloadJson) {
  try {
    switch (method) {
      case 'get_locales':
        return ok(locales())
      case 'get_calendars':
        return ok(calendars())
      default:
        return err('method_not_found', `Unknown localization method '${method}'`)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Locale settings are unavailable'
    return err('unavailable', message)
  }
}

const FALLBACK_LOCALE = 'en-US'

// https://wisevoter.com/country-rankings/countries-that-use-fahrenheit/
const USES_FAHRENHEIT = [
  'AG', 'BZ', 'VG', 'FM', 'MH', 'MS', 'KN', 'BS', 'CY', 'TC', 'US', 'LR', 'PW', 'KY',
]

// https://localizejs.com/articles/localizing-for-right-to-left-languages-the-issues-to-consider
const USES_RTL = ['ar', 'arc', 'ckb', 'dv', 'fa', 'ha', 'he', 'khw', 'ks', 'ps', 'sd', 'ur', 'yi']

/** @returns {string[]} */
function preferredTags() {
  try {
    if (typeof navigator !== 'undefined' && navigator) {
      const languages = navigator.languages
      if (languages && typeof languages.length === 'number' && languages.length > 0) {
        return Array.from(languages, (tag) => String(tag))
      }
      if (typeof navigator.language === 'string' && navigator.language) return [navigator.language]
    }
  } catch {
    // A missing or hostile navigator falls through to Intl.
  }
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      const tag = Intl.DateTimeFormat().resolvedOptions().locale
      if (tag) return [tag]
    }
  } catch {
    // Intl can throw on a broken runtime.
  }
  return [FALLBACK_LOCALE]
}

/** @returns {Record<string, unknown>[]} */
function locales() {
  return preferredTags().map((languageTag) => {
    let digitGroupingSeparator = null
    let decimalSeparator = null
    /** @type {Intl.Locale | null} */
    let locale = null
    try {
      const grouped = Array.from((10000).toLocaleString(languageTag)).filter((char) => char > '9' || char < '0')
      digitGroupingSeparator = grouped[0] || null
      decimalSeparator = (1.1).toLocaleString(languageTag).substring(1, 2) || null
      if (typeof Intl !== 'undefined' && typeof Intl.Locale === 'function') {
        locale = new Intl.Locale(languageTag)
      }
    } catch {
      // Grandfathered tags such as en-GB-oed are valid but Intl.Locale rejects them.
    }
    const language = (locale && locale.language) || languageTag.split('-')[0] || 'en'
    const region = (locale && locale.region) || null
    return {
      language_tag: languageTag,
      language_code: language || null,
      language_script_code: (locale && locale.script) || null,
      region_code: region,
      language_region_code: region,
      currency_code: null,
      currency_symbol: null,
      language_currency_code: null,
      language_currency_symbol: null,
      decimal_separator: decimalSeparator,
      digit_grouping_separator: digitGroupingSeparator,
      text_direction: textDirection(locale, language),
      measurement_system: null,
      temperature_unit: region ? (USES_FAHRENHEIT.includes(region) ? 'fahrenheit' : 'celsius') : null,
    }
  })
}

/**
 * @param {Intl.Locale | null} locale
 * @param {string} language
 */
function textDirection(locale, language) {
  try {
    const info = locale && typeof locale.getTextInfo === 'function' ? locale.getTextInfo() : null
    const direction = (info && info.direction) || (locale && locale.textInfo && locale.textInfo.direction)
    if (direction === 'rtl' || direction === 'ltr') return direction
  } catch {
    // getTextInfo is missing or throws in older engines.
  }
  return USES_RTL.includes(language) ? 'rtl' : 'ltr'
}

/** @returns {Record<string, unknown>[]} */
function calendars() {
  /** @type {(Intl.ResolvedDateTimeFormatOptions & { calendars?: string[], timeZones?: string[], hourCycles?: string[], weekInfo?: { firstDay?: number } }) | null} */
  let options = null
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
      options = Intl.DateTimeFormat().resolvedOptions()
    }
  } catch {
    options = null
  }
  return [{
    calendar: (options && (options.calendar || (options.calendars && options.calendars[0]))) || null,
    time_zone: (options && (options.timeZone || (options.timeZones && options.timeZones[0]))) || null,
    uses_24hour_clock: uses24HourClock(options),
    first_weekday: firstWeekday(options),
  }]
}

/** @param {(Intl.ResolvedDateTimeFormatOptions & { hourCycles?: string[] }) | null} options */
function uses24HourClock(options) {
  let hourCycle = options && (options.hourCycle || (options.hourCycles && options.hourCycles[0]))
  if (typeof hourCycle !== 'string') {
    try {
      const withHour = Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions()
      hourCycle = withHour.hourCycle
    } catch {
      hourCycle = undefined
    }
  }
  return typeof hourCycle === 'string' ? hourCycle.startsWith('h2') : null
}

/**
 * Sunday is 1, matching iOS and Android. Intl numbers Monday as 1.
 * @param {(Intl.ResolvedDateTimeFormatOptions & { weekInfo?: { firstDay?: number } }) | null} options
 */
function firstWeekday(options) {
  const fromOptions = toSundayFirst(options && options.weekInfo && options.weekInfo.firstDay)
  if (fromOptions != null) return fromOptions
  try {
    const tag = options && options.locale
    if (!tag || typeof Intl === 'undefined' || typeof Intl.Locale !== 'function') return null
    const locale = new Intl.Locale(tag)
    const info = (typeof locale.getWeekInfo === 'function' ? locale.getWeekInfo() : null) || locale.weekInfo
    return toSundayFirst(info && info.firstDay)
  } catch {
    return null
  }
}

/** @param {unknown} day */
function toSundayFirst(day) {
  if (typeof day !== 'number' || day < 1 || day > 7) return null
  return day === 7 ? 1 : day + 1
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
