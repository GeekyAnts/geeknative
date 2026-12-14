import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import { describe, test } from 'node:test'
import { cryptoPlugin } from '../web/index.js'

const HELLO_SHA256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await cryptoPlugin('paste', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /paste/)
  })

  test('a call during server rendering returns an envelope', async () => {
    await withCrypto(undefined, async () => {
      const body = JSON.parse(await cryptoPlugin('digest_string', '{"algorithm":"sha256","data":"hello","encoding":"hex"}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'unavailable')
      const sealed = JSON.parse(await cryptoPlugin('sealed_from_combined', JSON.stringify({
        combined: [...ones(12), 9, 9, ...twos(16)],
      })))
      assert.equal(sealed.ok, true)
      assert.deepEqual(sealed.data.ciphertext, [9, 9])
      assert.equal(sealed.data.iv_size, 12)
      assert.equal(sealed.data.tag_size, 16)
    })
  })

  test('digest_string hashes hello and md5 is unavailable', async () => {
    await withCrypto(webcrypto, async () => {
      const hex = JSON.parse(await cryptoPlugin('digest_string', JSON.stringify({
        algorithm: 'sha256',
        data: 'hello',
        encoding: 'hex',
      })))
      assert.deepEqual(hex, { ok: true, data: HELLO_SHA256 })
      const base64 = JSON.parse(await cryptoPlugin('digest_string', JSON.stringify({
        algorithm: 'sha256',
        data: 'hello',
        encoding: 'base64',
      })))
      assert.equal(base64.data, createHash('sha256').update('hello').digest('base64'))
      const md5 = JSON.parse(await cryptoPlugin('digest', JSON.stringify({
        algorithm: 'md5',
        data: [1, 2, 3],
      })))
      assert.equal(md5.ok, false)
      assert.equal(md5.code, 'unavailable')
    })
  })

  test('random bytes, values, and uuid come from the stub', async () => {
    await withCrypto(webcrypto, async () => {
      const bytes = JSON.parse(await cryptoPlugin('get_random_bytes', '{"byte_count":16.9}'))
      assert.equal(bytes.ok, true)
      assert.equal(bytes.data.length, 16)
      const values = JSON.parse(await cryptoPlugin('get_random_values', '{"kind":"uint8","length":4}'))
      assert.equal(values.ok, true)
      assert.equal(values.data.kind, 'uint8')
      assert.equal(values.data.values.length, 4)
      const uuid = JSON.parse(await cryptoPlugin('random_uuid', '{}'))
      assert.match(uuid.data, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      const huge = JSON.parse(await cryptoPlugin('get_random_bytes', '{"byte_count":1025}'))
      assert.equal(huge.code, 'invalid_argument')
    })
  })

  test('aes round trip works and aes-192 is unavailable', async () => {
    await withCrypto(webcrypto, async () => {
      const generated = JSON.parse(await cryptoPlugin('generate_key', '{"size":256}'))
      assert.equal(generated.ok, true)
      assert.equal(generated.data.bytes.length, 32)
      const encrypted = JSON.parse(await cryptoPlugin('aes_encrypt', JSON.stringify({
        plaintext: [...Buffer.from('hello')],
        key: generated.data,
        tag_length: 16,
      })))
      assert.equal(encrypted.ok, true)
      assert.equal(encrypted.data.tag.length, 16)
      const decrypted = JSON.parse(await cryptoPlugin('aes_decrypt', JSON.stringify({
        sealed: encrypted.data,
        key: generated.data,
        output: 'bytes',
      })))
      assert.deepEqual(decrypted.data, [...Buffer.from('hello')])
      const aes192 = JSON.parse(await cryptoPlugin('generate_key', '{"size":192}'))
      assert.equal(aes192.ok, false)
      assert.equal(aes192.code, 'unavailable')
    })
  })
})

/**
 * @param {number} count
 */
function ones(count) {
  return Array.from({ length: count }, () => 1)
}

/**
 * @param {number} count
 */
function twos(count) {
  return Array.from({ length: count }, () => 2)
}

const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto')

/**
 * @param {unknown} value
 * @param {() => Promise<void>} run
 */
async function withCrypto(value, run) {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  })
  try {
    await run()
  } finally {
    if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto)
    else delete globalThis.crypto
  }
}
