import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { locationPlugin, placeName } from '../web/index.js'

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await locationPlugin('watch', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /watch/)
  })

  test('there is no last fix and no geolocation during server rendering', async () => {
    await withHost(() => {
      setNavigator({})
    }, async () => {
      const last = JSON.parse(await locationPlugin('get_last_known_location', '{}'))
      assert.equal(last.ok, true)
      assert.equal(last.data, null)
      const permission = JSON.parse(await locationPlugin('get_permission', '{}'))
      assert.equal(permission.data, 'denied')
      const current = JSON.parse(await locationPlugin('get_current_location', '{"accuracy":"high"}'))
      assert.equal(current.ok, false)
      assert.equal(current.code, 'location_unavailable')
    })
  })

  test('permission follows the Permissions API', async () => {
    await withHost(() => {
      setNavigator({
        geolocation: {},
        permissions: {
          async query() {
            return { state: 'granted' }
          },
        },
      })
    }, async () => {
      assert.deepEqual(JSON.parse(await locationPlugin('request_permission', '{"precise":true}')), {
        ok: true,
        data: 'granted',
      })
    })
  })

  test('a permissions query that throws stays undetermined', async () => {
    await withHost(() => {
      setNavigator({
        geolocation: {},
        permissions: {
          async query() {
            throw new Error('unsupported')
          },
        },
      })
    }, async () => {
      assert.deepEqual(JSON.parse(await locationPlugin('get_permission', '{}')), {
        ok: true,
        data: 'undetermined',
      })
    })
  })

  test('a high accuracy reading is stored and returned again', async () => {
    /** @type {PositionOptions | undefined} */
    let options
    await withHost(() => {
      setNavigator({
        geolocation: {
          getCurrentPosition(success, _failure, requested) {
            options = requested
            success({ coords: { latitude: 12.97, longitude: 77.59, accuracy: 6 } })
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await locationPlugin('get_current_location', '{"accuracy":"high"}'))
      assert.equal(body.ok, true)
      assert.deepEqual(body.data, { latitude: 12.97, longitude: 77.59, accuracy: 6, name: null })
      assert.equal(options.enableHighAccuracy, true)
      assert.equal(options.maximumAge, 0)
      const remembered = JSON.parse(await locationPlugin('get_last_known_location', '{}'))
      assert.deepEqual(remembered.data, body.data)
    })
  })

  test('balanced accuracy does not ask for the precise reading', async () => {
    /** @type {boolean | undefined} */
    let high
    await withHost(() => {
      setNavigator({
        geolocation: {
          getCurrentPosition(success, _failure, requested) {
            high = requested.enableHighAccuracy
            success({ coords: { latitude: 1, longitude: 2, accuracy: 100 } })
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await locationPlugin('get_current_location', '{"accuracy":"balanced"}'))
      assert.equal(body.ok, true)
      assert.equal(high, false)
    })
  })

  test('a reverse geocode fills the location name', async () => {
    await withHost(() => {
      setNavigator({
        geolocation: {
          getCurrentPosition(success) {
            success({ coords: { latitude: 12.97, longitude: 77.59, accuracy: 6 } })
          },
        },
      })
      globalThis.fetch = async (url) => {
        assert.match(String(url), /nominatim\.openstreetmap\.org\/reverse/)
        assert.match(String(url), /lat=12\.97/)
        assert.match(String(url), /lon=77\.59/)
        return {
          ok: true,
          async json() {
            return {
              name: 'Bengaluru',
              display_name: 'Bengaluru, Karnataka, India',
              address: { city: 'Bengaluru', state: 'Karnataka', country: 'India' },
            }
          },
        }
      }
    }, async () => {
      const body = JSON.parse(await locationPlugin('get_current_location', '{"accuracy":"high"}'))
      assert.equal(body.ok, true)
      assert.equal(body.data.name, 'Bengaluru, Karnataka, India')
      const remembered = JSON.parse(await locationPlugin('get_last_known_location', '{}'))
      assert.equal(remembered.data.name, 'Bengaluru, Karnataka, India')
    })
  })

  test('placeName prefers city, region, and country', () => {
    assert.equal(
      placeName({
        name: 'MG Road',
        display_name: 'MG Road, Bengaluru, Karnataka, India',
        address: { city: 'Bengaluru', state: 'Karnataka', country: 'India' },
      }),
      'Bengaluru, Karnataka, India',
    )
    assert.equal(placeName({ display_name: 'Somewhere' }), 'Somewhere')
    assert.equal(placeName(null), null)
  })

  test('a denied geolocation error stays permission_denied', async () => {
    await withHost(() => {
      setNavigator({
        geolocation: {
          getCurrentPosition(_success, failure) {
            failure({ code: 1, message: 'denied' })
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await locationPlugin('get_current_location', '{"accuracy":"low"}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'permission_denied')
      assert.equal(body.message, 'denied')
    })
  })

  test('any other geolocation error is location_unavailable', async () => {
    await withHost(() => {
      setNavigator({
        geolocation: {
          getCurrentPosition(_success, failure) {
            failure({ code: 2, message: 'position unavailable' })
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await locationPlugin('get_current_location', '{"accuracy":"low"}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'location_unavailable')
    })
  })
})

/**
 * @param {() => void} install
 * @param {() => Promise<void>} run
 */
async function withHost(install, run) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => {
    throw new Error('offline')
  }
  install()
  try {
    await run()
  } finally {
    globalThis.fetch = originalFetch
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  }
}

/** Node's `navigator` is a getter, so a test host has to replace the property. */
function setNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  })
}
