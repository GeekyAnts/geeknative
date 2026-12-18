import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { batteryPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await batteryPlugin('charge_now', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /charge_now/)
  })

  test('a browser without the Battery Status API is unavailable', async () => {
    await withNavigator({}, async () => {
      assert.deepEqual(JSON.parse(await batteryPlugin('is_available', '{}')), { ok: true, data: false })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_level', '{}')), { ok: true, data: -1 })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_state', '{}')), { ok: true, data: 'unknown' })
      assert.deepEqual(JSON.parse(await batteryPlugin('is_low_power_mode_enabled', '{}')), { ok: true, data: false })
      assert.deepEqual(JSON.parse(await batteryPlugin('is_battery_optimization_enabled', '{}')), { ok: true, data: false })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_power_state', '{}')), {
        ok: true,
        data: { battery_level: -1, battery_state: 'unknown', low_power_mode: false },
      })
    })
  })

  test('a charging battery reports its level', async () => {
    await withNavigator({
      async getBattery() {
        return { level: 0.4, charging: true }
      },
    }, async () => {
      assert.deepEqual(JSON.parse(await batteryPlugin('is_available', '{}')), { ok: true, data: true })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_level', '{}')), { ok: true, data: 0.4 })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_state', '{}')), { ok: true, data: 'charging' })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_power_state', '{}')), {
        ok: true,
        data: { battery_level: 0.4, battery_state: 'charging', low_power_mode: false },
      })
    })
  })

  test('an unplugged battery is not charging', async () => {
    await withNavigator({
      async getBattery() {
        return { level: 0.8, charging: false }
      },
    }, async () => {
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_state', '{}')), { ok: true, data: 'unplugged' })
    })
  })

  test('a thrown Battery Status read is unavailable', async () => {
    await withNavigator({
      async getBattery() {
        throw new Error('blocked')
      },
    }, async () => {
      assert.deepEqual(JSON.parse(await batteryPlugin('is_available', '{}')), { ok: true, data: false })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_level', '{}')), { ok: true, data: -1 })
      assert.deepEqual(JSON.parse(await batteryPlugin('get_battery_state', '{}')), { ok: true, data: 'unknown' })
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
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
  }
}
