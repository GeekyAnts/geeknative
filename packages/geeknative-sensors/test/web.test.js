import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { sensorsPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await sensorsPlugin('charge_now', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /charge_now/)
  })

  test('server rendering does not throw', async () => {
    assert.deepEqual(JSON.parse(await sensorsPlugin('accelerometer_is_available', '{}')), { ok: true, data: false })
    const listen = JSON.parse(await sensorsPlugin('accelerometer_add_listener', '{}'))
    assert.equal(listen.ok, false)
    assert.equal(listen.code, 'unavailable')
    assert.deepEqual(JSON.parse(await sensorsPlugin('magnetometer_is_available', '{}')), { ok: true, data: false })
    assert.deepEqual(JSON.parse(await sensorsPlugin('barometer_is_available', '{}')), { ok: true, data: false })
    assert.deepEqual(JSON.parse(await sensorsPlugin('light_sensor_is_available', '{}')), { ok: true, data: false })
    assert.deepEqual(JSON.parse(await sensorsPlugin('pedometer_is_available', '{}')), { ok: true, data: false })
  })

  test('every module method is implemented', async () => {
    const manifest = JSON.parse(readFileSync(new URL('../geeknative.module.json', import.meta.url), 'utf8'))
    for (const method of manifest.methods) {
      const body = JSON.parse(await sensorsPlugin(method, '{}'))
      assert.notEqual(body.code, 'method_not_found', method)
      assert.equal(typeof body.ok, 'boolean', method)
    }
  })

  test('the browser cannot set an update interval', async () => {
    const body = JSON.parse(await sensorsPlugin('gyroscope_set_update_interval', '{"interval_ms":16}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'unavailable')
  })

  test('a step range that runs backwards is invalid_range', async () => {
    const body = JSON.parse(await sensorsPlugin('pedometer_get_step_count', '{"start":5,"end":1}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_range')
  })

  test('pedometer history is unavailable', async () => {
    const body = JSON.parse(await sensorsPlugin('pedometer_get_step_count', '{"start":1,"end":5}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'unavailable')
    const watch = JSON.parse(await sensorsPlugin('pedometer_watch_step_count', '{}'))
    assert.equal(watch.code, 'unavailable')
  })

  test('accelerometer maps deviceorientation into g-style axes', async () => {
    const listeners = new Map()
    await withBrowser(() => {
      installWindow(listeners)
      defineGlobal('DeviceOrientationEvent', function DeviceOrientationEvent() {})
      defineGlobal('navigator', { userAgent: 'Mozilla/5.0' })
    }, async () => {
      assert.deepEqual(JSON.parse(await sensorsPlugin('accelerometer_is_available', '{}')), { ok: true, data: true })
      const added = JSON.parse(await sensorsPlugin('accelerometer_add_listener', '{}'))
      assert.equal(added.ok, true)
      assert.equal(typeof added.data.id, 'string')
      listeners.get('deviceorientation')({ alpha: null, beta: 1, gamma: 1, timeStamp: 1000 })
      listeners.get('deviceorientation')({ alpha: 180, beta: 90, gamma: 0, timeStamp: 2000 })
      const updates = JSON.parse(await sensorsPlugin('accelerometer_take_updates', '{}'))
      assert.equal(updates.ok, true)
      assert.equal(updates.data.length, 1)
      assert.equal(updates.data[0].x, 0)
      assert.equal(updates.data[0].y, 90 * (Math.PI / 180))
      assert.equal(updates.data[0].z, Math.PI)
      assert.equal(updates.data[0].timestamp, 2)
      const cleared = JSON.parse(await sensorsPlugin('accelerometer_take_updates', '{}'))
      assert.deepEqual(cleared.data, [])
    })
  })

  test('gyroscope uses accelerationIncludingGravity', async () => {
    const listeners = new Map()
    await withBrowser(() => {
      installWindow(listeners)
      defineGlobal('DeviceMotionEvent', function DeviceMotionEvent() {})
      defineGlobal('navigator', { userAgent: 'Mozilla/5.0' })
    }, async () => {
      assert.equal(JSON.parse(await sensorsPlugin('gyroscope_add_listener', '{}')).ok, true)
      listeners.get('devicemotion')({
        accelerationIncludingGravity: null,
        timeStamp: 1000,
      })
      listeners.get('devicemotion')({
        accelerationIncludingGravity: { x: 1, y: 2, z: 3 },
        timeStamp: 4000,
      })
      const updates = JSON.parse(await sensorsPlugin('gyroscope_take_updates', '{}'))
      assert.deepEqual(updates.data, [{ x: 1, y: 2, z: 3, timestamp: 4 }])
    })
  })

  test('device motion leaves rotation null', async () => {
    const listeners = new Map()
    await withBrowser(() => {
      installWindow(listeners, { orientation: 90 })
      defineGlobal('DeviceMotionEvent', function DeviceMotionEvent() {})
      defineGlobal('navigator', { userAgent: 'Mozilla/5.0' })
    }, async () => {
      assert.equal(JSON.parse(await sensorsPlugin('device_motion_add_listener', '{}')).ok, true)
      listeners.get('devicemotion')({
        acceleration: { x: 0.2, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 0.2, y: 0, z: 9.8 },
        rotationRate: { alpha: 1, beta: 2, gamma: 3 },
        interval: 16,
        timeStamp: 500,
      })
      const updates = JSON.parse(await sensorsPlugin('device_motion_take_updates', '{}'))
      assert.equal(updates.data.length, 1)
      assert.equal(updates.data[0].rotation, null)
      assert.deepEqual(updates.data[0].acceleration, { x: 0.2, y: 0, z: 0, timestamp: 0.5 })
      assert.deepEqual(updates.data[0].rotation_rate, { alpha: 1, beta: 2, gamma: 3, timestamp: 0.5 })
      assert.equal(updates.data[0].interval, 16)
      assert.equal(updates.data[0].orientation, 90)
    })
  })

  test('magnetometer and light stay unavailable in the browser', async () => {
    await withBrowser(() => {
      installWindow(new Map())
      defineGlobal('DeviceMotionEvent', function DeviceMotionEvent() {})
      defineGlobal('DeviceOrientationEvent', function DeviceOrientationEvent() {})
      defineGlobal('navigator', { userAgent: 'Mozilla/5.0' })
    }, async () => {
      for (const method of [
        'magnetometer_add_listener',
        'magnetometer_uncalibrated_add_listener',
        'barometer_add_listener',
        'light_sensor_add_listener',
      ]) {
        const body = JSON.parse(await sensorsPlugin(method, '{}'))
        assert.equal(body.ok, false, method)
        assert.equal(body.code, 'unavailable', method)
      }
    })
  })

  test('a permission request outside a gesture is not_allowed', async () => {
    await withBrowser(() => {
      installWindow(new Map())
      function DeviceMotionEvent() {}
      DeviceMotionEvent.requestPermission = async () => {
        const error = new Error('blocked')
        error.name = 'NotAllowedError'
        throw error
      }
      defineGlobal('DeviceMotionEvent', DeviceMotionEvent)
      defineGlobal('navigator', { userAgent: 'Mozilla/5.0' })
    }, async () => {
      const body = JSON.parse(await sensorsPlugin('device_motion_request_permissions', '{}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'not_allowed')
    })
  })

  test('a denied motion permission does not start listening', async () => {
    await withBrowser(() => {
      installWindow(new Map())
      function DeviceMotionEvent() {}
      DeviceMotionEvent.requestPermission = async () => 'denied'
      defineGlobal('DeviceMotionEvent', DeviceMotionEvent)
      defineGlobal('navigator', { userAgent: 'Mozilla/5.0' })
    }, async () => {
      const permission = JSON.parse(await sensorsPlugin('gyroscope_request_permissions', '{}'))
      assert.equal(permission.ok, true)
      assert.equal(permission.data.status, 'denied')
      assert.equal(permission.data.granted, false)
      const listen = JSON.parse(await sensorsPlugin('gyroscope_add_listener', '{}'))
      assert.equal(listen.ok, false)
      assert.equal(listen.code, 'permission_denied')
    })
  })
})

const browserGlobals = ['window', 'navigator', 'DeviceOrientationEvent', 'DeviceMotionEvent']

/**
 * @param {() => void} setup
 * @param {() => Promise<void>} run
 */
async function withBrowser(setup, run) {
  const previous = new Map(browserGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  setup()
  try {
    await run()
  } finally {
    await sensorsPlugin('accelerometer_remove_all_listeners', '{}')
    await sensorsPlugin('gyroscope_remove_all_listeners', '{}')
    await sensorsPlugin('device_motion_remove_all_listeners', '{}')
    await sensorsPlugin('accelerometer_take_updates', '{}')
    await sensorsPlugin('gyroscope_take_updates', '{}')
    await sensorsPlugin('device_motion_take_updates', '{}')
    for (const key of browserGlobals) {
      const descriptor = previous.get(key)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  }
}

/**
 * @param {Map<string, (event: unknown) => void>} listeners
 * @param {{ orientation?: number }} [extras]
 */
function installWindow(listeners, extras = {}) {
  defineGlobal('window', {
    orientation: extras.orientation ?? 0,
    addEventListener(type, listener) {
      listeners.set(type, listener)
    },
    removeEventListener(type) {
      listeners.delete(type)
    },
  })
}

/** @param {string} key @param {unknown} value */
function defineGlobal(key, value) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  })
}
