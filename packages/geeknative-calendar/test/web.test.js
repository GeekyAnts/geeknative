import assert from 'node:assert/strict'
import test from 'node:test'
import { calendarPlugin } from '../web/index.js'

test('an unknown method is an error envelope', async () => {
  const body = JSON.parse(await calendarPlugin('draft', '{}'))
  assert.equal(body.ok, false)
  assert.equal(body.code, 'method_not_found')
  assert.match(body.message, /draft/)
})

test('a known call is unavailable in the browser', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: { userAgent: 'test' },
  })
  try {
    const body = JSON.parse(await calendarPlugin('get_calendars', '{}'))
    assert.deepEqual(body, {
      ok: false,
      code: 'unavailable',
      message: 'Calendar is not available',
    })
    const created = JSON.parse(await calendarPlugin('create_event', JSON.stringify({
      calendar_id: 'cal-1',
      title: 'Meet',
      start_date: '2026-06-01T15:00:00.000Z',
      end_date: '2026-06-01T16:00:00.000Z',
    })))
    assert.equal(created.ok, false)
    assert.equal(created.code, 'unavailable')
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
    else delete globalThis.navigator
  }
})

test('server render returns an envelope', async () => {
  const previousWindow = globalThis.window
  const previousNavigator = globalThis.navigator
  delete globalThis.window
  delete globalThis.navigator
  const body = JSON.parse(await calendarPlugin('get_calendars', '{}'))
  assert.equal(body.ok, false)
  assert.equal(body.code, 'unavailable')
  if (previousWindow === undefined) delete globalThis.window
  else globalThis.window = previousWindow
  if (previousNavigator === undefined) delete globalThis.navigator
  else globalThis.navigator = previousNavigator
})

test('a bad payload is an error envelope', async () => {
  const broken = JSON.parse(await calendarPlugin('get_calendar', '{'))
  assert.equal(broken.ok, false)
  assert.equal(broken.code, 'invalid_payload')
  const missing = JSON.parse(await calendarPlugin('create_event', JSON.stringify({ calendar_id: 'cal-1' })))
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'invalid_payload')
  assert.match(missing.message, /start_date/)
})
