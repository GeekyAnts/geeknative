import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { brightnessPlugin } from '../web/index.js'

describe('web host', () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await brightnessPlugin('dim_screen', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /dim_screen/)
  })

  test('brightness is unavailable and permission is denied', async () => {
    assert.deepEqual(JSON.parse(await brightnessPlugin('is_available', '{}')), { ok: true, data: false })
    assert.deepEqual(JSON.parse(await brightnessPlugin('get_permission', '{}')), { ok: true, data: 'denied' })
    assert.deepEqual(JSON.parse(await brightnessPlugin('request_permission', '{}')), { ok: true, data: 'denied' })
  })

  test('reads are unavailable', async () => {
    for (const method of [
      'get_brightness',
      'get_system_brightness',
      'get_system_brightness_mode',
      'is_using_system_brightness',
      'restore_system_brightness',
    ]) {
      const body = JSON.parse(await brightnessPlugin(method, '{}'))
      assert.equal(body.ok, false, method)
      assert.equal(body.code, 'brightness_unavailable', method)
    }
  })

  test('a level outside 0 to 1 is rejected before the platform error', async () => {
    for (const method of ['set_brightness', 'set_system_brightness']) {
      const missing = JSON.parse(await brightnessPlugin(method, '{}'))
      assert.equal(missing.code, 'invalid_argument', method)
      const high = JSON.parse(await brightnessPlugin(method, '{"brightness":1.5}'))
      assert.equal(high.code, 'invalid_argument', method)
      const valid = JSON.parse(await brightnessPlugin(method, '{"brightness":0.4}'))
      assert.equal(valid.ok, false, method)
      assert.equal(valid.code, 'brightness_unavailable', method)
    }
  })

  test('a brightness mode is checked before the platform error', async () => {
    const bad = JSON.parse(await brightnessPlugin('set_system_brightness_mode', '{"mode":"dim"}'))
    assert.equal(bad.code, 'invalid_argument')
    const manual = JSON.parse(await brightnessPlugin('set_system_brightness_mode', '{"mode":"manual"}'))
    assert.equal(manual.ok, false)
    assert.equal(manual.code, 'brightness_unavailable')
  })
})
