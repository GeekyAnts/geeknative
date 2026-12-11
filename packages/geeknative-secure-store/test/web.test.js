import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { secureStorePlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await secureStorePlugin('wipe', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /wipe/)
  })

  test('a bad payload is an error envelope', async () => {
    const body = JSON.parse(await secureStorePlugin('get_item', '{'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_argument')
  })

  test('a browser without localStorage is unavailable', async () => {
    await withStorage(null, async () => {
      assert.deepEqual(JSON.parse(await secureStorePlugin('is_available', '{}')), { ok: true, data: false })
      assert.deepEqual(JSON.parse(await secureStorePlugin('can_use_biometric_authentication', '{}')), {
        ok: true,
        data: false,
      })
      for (const method of ['set_item', 'get_item', 'delete_item']) {
        const body = JSON.parse(await secureStorePlugin(method, JSON.stringify({ key: 'token', value: 'secret' })))
        assert.equal(body.ok, false)
        assert.equal(body.code, 'secure_store_unavailable')
      }
    })
  })

  test('set, get, overwrite, and delete round-trip', async () => {
    await withStorage(memoryStorage(), async () => {
      assert.deepEqual(JSON.parse(await secureStorePlugin('is_available', '{}')), { ok: true, data: true })
      assert.deepEqual(JSON.parse(await secureStorePlugin('can_use_biometric_authentication', '{}')), {
        ok: true,
        data: false,
      })
      assert.deepEqual(JSON.parse(await secureStorePlugin('get_item', JSON.stringify({ key: 'token' }))), {
        ok: true,
        data: null,
      })
      assert.deepEqual(
        JSON.parse(await secureStorePlugin('set_item', JSON.stringify({ key: 'token', value: 'one' }))),
        { ok: true, data: null },
      )
      assert.deepEqual(JSON.parse(await secureStorePlugin('get_item', JSON.stringify({ key: 'token' }))), {
        ok: true,
        data: 'one',
      })
      assert.equal(
        JSON.parse(await secureStorePlugin('set_item', JSON.stringify({
          key: 'token',
          value: 'two',
          keychain_service: 'other',
          require_authentication: true,
        }))).ok,
        true,
      )
      assert.deepEqual(JSON.parse(await secureStorePlugin('get_item', JSON.stringify({ key: 'token' }))), {
        ok: true,
        data: 'two',
      })
      assert.equal(
        JSON.parse(await secureStorePlugin('delete_item', JSON.stringify({ key: 'token' }))).ok,
        true,
      )
      assert.deepEqual(JSON.parse(await secureStorePlugin('get_item', JSON.stringify({ key: 'token' }))), {
        ok: true,
        data: null,
      })
    })
  })
})

/** @returns {Storage} */
function memoryStorage() {
  const values = new Map()
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null
    },
    setItem(key, value) {
      values.set(String(key), String(value))
    },
    removeItem(key) {
      values.delete(key)
    },
  }
}

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

/**
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null} storage
 * @param {() => Promise<void>} run
 */
async function withStorage(storage, run) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: storage,
  })
  try {
    await run()
  } finally {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else delete globalThis.localStorage
  }
}
