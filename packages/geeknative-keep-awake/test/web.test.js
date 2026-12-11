import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { keepAwakePlugin } from '../web/index.js'

describe('web host', { concurrency: 1 }, () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

  afterEach(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
    else delete globalThis.navigator
  })

  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await keepAwakePlugin('sleep', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /sleep/)
  })

  test('a browser without a wake lock is unavailable', async () => {
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
    assert.deepEqual(JSON.parse(await keepAwakePlugin('is_available', '{}')), { ok: true, data: false })
    const body = JSON.parse(await keepAwakePlugin('activate', '{}'))
    assert.equal(body.code, 'keep_awake_unavailable')
  })

  test('one wake lock covers every tag and the last release drops it', async () => {
    const calls = []
    let released = false
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        wakeLock: {
          request: async (type) => {
            calls.push(type)
            return { release: async () => { released = true } }
          },
        },
      },
      configurable: true,
    })
    assert.deepEqual(JSON.parse(await keepAwakePlugin('is_available', '{}')), { ok: true, data: true })
    assert.equal(JSON.parse(await keepAwakePlugin('activate', '{}')).ok, true)
    assert.equal(JSON.parse(await keepAwakePlugin('activate', '{"tag":"video"}')).ok, true)
    assert.deepEqual(calls, ['screen'])
    assert.equal(released, false)

    const missing = JSON.parse(await keepAwakePlugin('deactivate', '{"tag":"map"}'))
    assert.equal(missing.code, 'tag_not_active')
    assert.equal(JSON.parse(await keepAwakePlugin('deactivate', '{}')).ok, true)
    assert.equal(released, false)
    assert.equal(JSON.parse(await keepAwakePlugin('deactivate', '{"tag":"video"}')).ok, true)
    assert.equal(released, true)
  })

  test('a refused wake lock is not_allowed and does not keep the tag', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        wakeLock: {
          request: async () => {
            const error = new Error('gesture required')
            error.name = 'NotAllowedError'
            throw error
          },
        },
      },
      configurable: true,
    })
    const body = JSON.parse(await keepAwakePlugin('activate', '{"tag":"video"}'))
    assert.equal(body.code, 'not_allowed')
    const missing = JSON.parse(await keepAwakePlugin('deactivate', '{"tag":"video"}'))
    assert.equal(missing.code, 'tag_not_active')
  })

  test('an empty tag is rejected', async () => {
    for (const method of ['activate', 'deactivate']) {
      const body = JSON.parse(await keepAwakePlugin(method, '{"tag":""}'))
      assert.equal(body.code, 'invalid_argument', method)
    }
  })
})
