import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { localizationPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await localizationPlugin('set_locale', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /set_locale/)
  })

  test('preferred languages keep order and leave currency null', async () => {
    await withNavigator({ languages: ['pl-PL', 'en-US'], language: 'en-US' }, async () => {
      const body = JSON.parse(await localizationPlugin('get_locales', 'not json'))
      assert.equal(body.ok, true)
      assert.equal(body.data.length, 2)
      const polish = body.data[0]
      assert.equal(polish.language_tag, 'pl-PL')
      assert.equal(polish.language_code, 'pl')
      assert.equal(polish.region_code, 'PL')
      assert.equal(polish.language_region_code, 'PL')
      assert.equal(polish.text_direction, 'ltr')
      assert.equal(polish.decimal_separator, ',')
      assert.equal(polish.measurement_system, null)
      assert.equal(polish.currency_code, null)
      assert.equal(polish.currency_symbol, null)
      assert.equal(polish.language_currency_code, null)
      assert.equal(polish.language_currency_symbol, null)
      assert.equal(polish.temperature_unit, 'celsius')
      assert.ok(polish.digit_grouping_separator === null || typeof polish.digit_grouping_separator === 'string')
      assert.equal(body.data[1].language_tag, 'en-US')
      assert.equal(body.data[1].decimal_separator, '.')
      assert.equal(body.data[1].digit_grouping_separator, ',')
      assert.equal(body.data[1].temperature_unit, 'fahrenheit')
    })
  })

  test('an Arabic language tag is right to left', async () => {
    await withNavigator({ languages: ['ar'], language: 'ar' }, async () => {
      const body = JSON.parse(await localizationPlugin('get_locales', '{}'))
      assert.equal(body.data[0].text_direction, 'rtl')
      assert.equal(body.data[0].region_code, null)
      assert.equal(body.data[0].temperature_unit, null)
    })
  })

  test('a missing navigator still returns an envelope', async () => {
    await withoutNavigator(async () => {
      const locales = JSON.parse(await localizationPlugin('get_locales', '{}'))
      assert.equal(locales.ok, true)
      assert.ok(locales.data.length >= 1)
      assert.equal(typeof locales.data[0].language_tag, 'string')
      assert.equal(locales.data[0].measurement_system, null)
      assert.equal(locales.data[0].currency_code, null)

      const calendars = JSON.parse(await localizationPlugin('get_calendars', '{}'))
      assert.equal(calendars.ok, true)
      assert.equal(calendars.data.length, 1)
      const calendar = calendars.data[0]
      assert.ok(calendar.calendar === null || typeof calendar.calendar === 'string')
      assert.ok(calendar.time_zone === null || typeof calendar.time_zone === 'string')
      assert.ok(calendar.uses_24hour_clock === null || typeof calendar.uses_24hour_clock === 'boolean')
      assert.ok(calendar.first_weekday === null || typeof calendar.first_weekday === 'number')
    })
  })

  test('a throwing navigator falls back instead of throwing', async () => {
    const navigator = {}
    Object.defineProperty(navigator, 'languages', { get() { throw new Error('blocked') } })
    Object.defineProperty(navigator, 'language', { get() { throw new Error('blocked') } })
    await withNavigator(navigator, async () => {
      const body = JSON.parse(await localizationPlugin('get_locales', '{}'))
      assert.equal(body.ok, true)
      assert.ok(body.data.length >= 1)
    })
  })

  test('calendars read Intl and do not throw', async () => {
    await withNavigator({ languages: ['en-US'], language: 'en-US' }, async () => {
      const body = JSON.parse(await localizationPlugin('get_calendars', '{}'))
      assert.equal(body.ok, true)
      assert.equal(body.data.length, 1)
      assert.equal(body.data[0].calendar, 'gregory')
      assert.equal(typeof body.data[0].time_zone, 'string')
      assert.equal(typeof body.data[0].uses_24hour_clock, 'boolean')
      assert.equal(body.data[0].first_weekday, 1)
    })
  })
})

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

/**
 * @param {Record<string, unknown>} navigator
 * @param {() => Promise<void>} run
 */
async function withNavigator(navigator, run) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: navigator,
  })
  try {
    await run()
  } finally {
    restoreNavigator()
  }
}

/** @param {() => Promise<void>} run */
async function withoutNavigator(run) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: undefined,
  })
  try {
    await run()
  } finally {
    restoreNavigator()
  }
}

function restoreNavigator() {
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  else delete globalThis.navigator
}
