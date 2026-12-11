import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { hapticPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await hapticPlugin('buzz', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /buzz/)
  })

  test('a call during server rendering succeeds without a pulse', async () => {
    await withHost(() => {
      setNavigator(undefined)
    }, async () => {
      assert.deepEqual(JSON.parse(await hapticPlugin('selection', '{}')), {
        ok: true,
        data: null,
      })
    })
  })

  test('impact vibrates for the style', async () => {
    /** @type {number | number[] | undefined} */
    let pattern
    await withHost(() => {
      setNavigator({
        vibrate(next) {
          pattern = next
          return true
        },
      })
    }, async () => {
      assert.deepEqual(JSON.parse(await hapticPlugin('impact', '{"style":"light"}')), {
        ok: true,
        data: null,
      })
      assert.equal(pattern, 10)
      await hapticPlugin('impact', '{"style":"medium"}')
      assert.equal(pattern, 20)
      await hapticPlugin('impact', '{"style":"heavy"}')
      assert.equal(pattern, 40)
    })
  })

  test('an impact style outside the three names is rejected', async () => {
    /** @type {number | number[] | undefined} */
    let pattern
    await withHost(() => {
      setNavigator({
        vibrate(next) {
          pattern = next
        },
      })
    }, async () => {
      const body = JSON.parse(await hapticPlugin('impact', '{"style":"soft"}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'invalid_payload')
      assert.equal(body.message, 'impact style must be light, medium, or heavy')
      assert.equal(pattern, undefined)
    })
  })

  test('notification vibrates the pattern for the kind', async () => {
    /** @type {number | number[] | undefined} */
    let pattern
    await withHost(() => {
      setNavigator({
        vibrate(next) {
          pattern = next
        },
      })
    }, async () => {
      await hapticPlugin('notification', '{"kind":"success"}')
      assert.deepEqual(pattern, [10, 40, 20])
      await hapticPlugin('notification', '{"kind":"warning"}')
      assert.deepEqual(pattern, [30])
      await hapticPlugin('notification', '{"kind":"error"}')
      assert.deepEqual(pattern, [40, 30, 40])
    })
  })

  test('a notification kind outside the three names is rejected', async () => {
    const body = JSON.parse(await hapticPlugin('notification', '{"kind":"info"}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_payload')
    assert.equal(body.message, 'notification kind must be success, warning, or error')
  })

  test('a payload that is not JSON is rejected', async () => {
    const body = JSON.parse(await hapticPlugin('impact', 'nope'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_payload')
    assert.equal(body.message, 'Haptic payload is not JSON')
  })

  test('selection is a short pulse', async () => {
    /** @type {number | number[] | undefined} */
    let pattern
    await withHost(() => {
      setNavigator({
        vibrate(next) {
          pattern = next
        },
      })
    }, async () => {
      const body = JSON.parse(await hapticPlugin('selection', '{}'))
      assert.equal(body.ok, true)
      assert.equal(pattern, 10)
    })
  })
})

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

/**
 * @param {() => void} install
 * @param {() => Promise<void>} run
 */
async function withHost(install, run) {
  install()
  try {
    await run()
  } finally {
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
