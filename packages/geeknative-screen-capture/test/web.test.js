import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { screenCapturePlugin } from '../web/index.js'

describe('web host', () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await screenCapturePlugin('record_screen', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /record_screen/)
  })

  test('a browser cannot block capture', async () => {
    assert.deepEqual(JSON.parse(await screenCapturePlugin('is_available', '{}')), {
      ok: true,
      data: false,
    })
    const prevented = JSON.parse(await screenCapturePlugin('prevent_screen_capture', '{"key":"checkout"}'))
    assert.equal(prevented.ok, false)
    assert.equal(prevented.code, 'not_available')
    assert.equal(prevented.message, 'Screen capture cannot be blocked in a browser')
    const allowed = JSON.parse(await screenCapturePlugin('allow_screen_capture', '{"key":"checkout"}'))
    assert.equal(allowed.code, 'not_available')
  })

  test('an empty key is rejected before the browser reports it cannot block', async () => {
    const body = JSON.parse(await screenCapturePlugin('prevent_screen_capture', '{"key":""}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_payload')
    assert.equal(body.message, 'screen capture key must not be empty')
  })

  test('a payload that is not JSON is rejected', async () => {
    const body = JSON.parse(await screenCapturePlugin('allow_screen_capture', 'nope'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_payload')
    assert.equal(body.message, 'screen capture payload is not JSON')
  })

  test('capture queries stay false and permission stays granted', async () => {
    assert.deepEqual(JSON.parse(await screenCapturePlugin('is_screen_capture_prevented', '{}')), {
      ok: true,
      data: false,
    })
    assert.deepEqual(JSON.parse(await screenCapturePlugin('is_screen_captured', '{}')), {
      ok: true,
      data: false,
    })
    assert.deepEqual(JSON.parse(await screenCapturePlugin('get_permission', '{}')), {
      ok: true,
      data: 'granted',
    })
    assert.deepEqual(JSON.parse(await screenCapturePlugin('request_permission', '{}')), {
      ok: true,
      data: 'granted',
    })
  })

  test('screenshot detection is unavailable and the count stays empty', async () => {
    const enabled = JSON.parse(await screenCapturePlugin('enable_screenshot_detection', '{}'))
    assert.equal(enabled.ok, false)
    assert.equal(enabled.code, 'not_available')
    assert.equal(enabled.message, 'Screenshot detection is not available in a browser')
    assert.deepEqual(JSON.parse(await screenCapturePlugin('disable_screenshot_detection', '{}')), {
      ok: true,
      data: null,
    })
    assert.deepEqual(JSON.parse(await screenCapturePlugin('take_screenshot_events', '{}')), {
      ok: true,
      data: { count: 0 },
    })
  })

  test('app switcher protection is unavailable once the blur is valid', async () => {
    const missing = JSON.parse(await screenCapturePlugin('enable_app_switcher_protection', '{}'))
    assert.equal(missing.ok, false)
    assert.equal(missing.code, 'not_available')
    assert.equal(missing.message, 'App switcher protection is not available in a browser')
    const body = JSON.parse(
      await screenCapturePlugin('enable_app_switcher_protection', '{"blur_intensity":1.5}'),
    )
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_argument')
    assert.equal(body.message, 'blur intensity must be a number between 0 and 1')
    assert.deepEqual(JSON.parse(await screenCapturePlugin('disable_app_switcher_protection', '{}')), {
      ok: true,
      data: null,
    })
  })
})
