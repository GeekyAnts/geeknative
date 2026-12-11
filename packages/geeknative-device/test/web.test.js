import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { devicePlugin } from '../web/index.js'

const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'
const ipad = 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15'
const androidPhone = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
const androidTablet = 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
const television = 'Mozilla/5.0 (Linux; Android 9; BRAVIA 4K GB) AppleWebKit/537.36'
const desktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5_0) AppleWebKit/537.36'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await devicePlugin('reboot', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /reboot/)
  })

  test('an empty user agent has no identity', async () => {
    await withNavigator({ userAgent: '' }, async () => {
      const info = JSON.parse(await devicePlugin('get_info', '{}'))
      assert.equal(info.ok, true)
      assert.equal(info.data.device_type, 'unknown')
      assert.equal(info.data.os_name, null)
      assert.equal(info.data.os_version, null)
      assert.equal(info.data.model_name, null)
      assert.equal(info.data.brand, null)
      assert.equal(info.data.is_device, true)
      assert.deepEqual(JSON.parse(await devicePlugin('get_device_type', '{}')), { ok: true, data: 'unknown' })
    })
  })

  test('user agents map to a device type and operating system', async () => {
    await expectClient(iphone, { device_type: 'phone', os_name: 'iOS', os_version: '17.4', model_name: 'iPhone' })
    await expectClient(ipad, { device_type: 'tablet', os_name: 'iPadOS', os_version: '17.4', model_name: 'iPad' })
    await expectClient(androidPhone, { device_type: 'phone', os_name: 'Android', os_version: '14', model_name: 'Pixel 8' })
    await expectClient(androidTablet, { device_type: 'tablet', os_name: 'Android', os_version: '14', model_name: 'Pixel Tablet' })
    await expectClient(television, { device_type: 'tv', os_name: 'Android', os_version: '9', model_name: null })
    await expectClient(desktop, { device_type: 'desktop', os_name: 'macOS', os_version: '14.5.0', model_name: null })
  })

  test('uptime, memory, features, root, and sideloading stay empty', async () => {
    assert.deepEqual(JSON.parse(await devicePlugin('get_uptime', '{}')), { ok: true, data: null })
    assert.deepEqual(JSON.parse(await devicePlugin('get_max_memory', '{}')), { ok: true, data: null })
    assert.deepEqual(JSON.parse(await devicePlugin('get_platform_features', '{}')), { ok: true, data: [] })
    assert.deepEqual(JSON.parse(await devicePlugin('is_rooted_experimental', '{}')), { ok: true, data: false })
    assert.deepEqual(JSON.parse(await devicePlugin('is_sideloading_enabled', '{}')), { ok: true, data: false })
    const blank = JSON.parse(await devicePlugin('has_platform_feature', '{"feature":""}'))
    assert.equal(blank.ok, false)
    assert.equal(blank.code, 'invalid_argument')
    assert.deepEqual(JSON.parse(await devicePlugin('has_platform_feature', '{"feature":"android.hardware.touchscreen"}')), {
      ok: true,
      data: false,
    })
  })
})

/**
 * @param {string} userAgent
 * @param {{ device_type: string, os_name: string, os_version: string, model_name: string | null }} expected
 */
async function expectClient(userAgent, expected) {
  await withNavigator({ userAgent }, async () => {
    const info = JSON.parse(await devicePlugin('get_info', '{}'))
    assert.equal(info.ok, true, userAgent)
    assert.equal(info.data.device_type, expected.device_type, userAgent)
    assert.equal(info.data.os_name, expected.os_name, userAgent)
    assert.equal(info.data.os_version, expected.os_version, userAgent)
    assert.equal(info.data.model_name, expected.model_name, userAgent)
    assert.deepEqual(JSON.parse(await devicePlugin('get_device_type', '{}')), {
      ok: true,
      data: expected.device_type,
    })
  })
}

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
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
  }
}
