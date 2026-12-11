import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { screenOrientationPlugin } from '../web/index.js'

describe('web host', { concurrency: 1 }, () => {
  const previous = globalThis.screen

  afterEach(() => {
    if (previous === undefined) delete globalThis.screen
    else globalThis.screen = previous
  })

  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await screenOrientationPlugin('spin', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /spin/)
  })

  test('a missing screen reads as unknown and cannot lock', async () => {
    delete globalThis.screen
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('get_orientation', '{}')), {
      ok: true,
      data: 'unknown',
    })
    const locked = JSON.parse(await screenOrientationPlugin('lock', '{"lock":"portrait_up"}'))
    assert.equal(locked.code, 'orientation_unavailable')
    const unlocked = JSON.parse(await screenOrientationPlugin('unlock', '{}'))
    assert.equal(unlocked.code, 'orientation_unavailable')
  })

  test('orientation type maps onto the shared names', async () => {
    globalThis.screen = { orientation: { type: 'landscape-primary' } }
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('get_orientation', '{}')), {
      ok: true,
      data: 'landscape_left',
    })
    globalThis.screen = { orientation: { type: 'diagonal' } }
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('get_orientation', '{}')), {
      ok: true,
      data: 'unknown',
    })
  })

  test('lock records the policy and unlock restores default', async () => {
    const calls = []
    globalThis.screen = {
      orientation: {
        type: 'portrait-primary',
        lock: async (value) => {
          calls.push(value)
        },
        unlock: () => {
          calls.push('unlock')
        },
      },
    }
    const locked = JSON.parse(await screenOrientationPlugin('lock', '{"lock":"landscape_right"}'))
    assert.deepEqual(locked, { ok: true, data: null })
    assert.deepEqual(calls, ['landscape-secondary'])
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('get_orientation_lock', '{}')), {
      ok: true,
      data: 'landscape_right',
    })
    const unlocked = JSON.parse(await screenOrientationPlugin('unlock', '{}'))
    assert.equal(unlocked.ok, true)
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('get_orientation_lock', '{}')), {
      ok: true,
      data: 'default',
    })
  })

  test('a refused lock is not_allowed and does not change the recorded policy', async () => {
    globalThis.screen = {
      orientation: {
        lock: async () => {
          const error = new Error('gesture required')
          error.name = 'NotAllowedError'
          throw error
        },
        unlock() {},
      },
    }
    await screenOrientationPlugin('unlock', '{}')
    const body = JSON.parse(await screenOrientationPlugin('lock', '{"lock":"landscape"}'))
    assert.equal(body.code, 'not_allowed')
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('get_orientation_lock', '{}')), {
      ok: true,
      data: 'default',
    })
  })

  test('other, unknown, and a missing policy are rejected', async () => {
    for (const payload of ['{"lock":"other"}', '{"lock":"unknown"}', '{}', '{"lock":"sideways"}']) {
      const locked = JSON.parse(await screenOrientationPlugin('lock', payload))
      assert.equal(locked.code, 'invalid_argument', payload)
    }
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('supports_orientation_lock', '{"lock":"portrait"}')), {
      ok: true,
      data: true,
    })
    assert.deepEqual(JSON.parse(await screenOrientationPlugin('supports_orientation_lock', '{"lock":"other"}')), {
      ok: true,
      data: false,
    })
    const missing = JSON.parse(await screenOrientationPlugin('supports_orientation_lock', '{}'))
    assert.equal(missing.code, 'invalid_argument')
  })
})
