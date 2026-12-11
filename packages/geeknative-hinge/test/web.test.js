import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { hingePlugin } from '../web/index.js'

describe('web host', () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await hingePlugin('fold', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /fold/)
  })

  test('the web platform has no hinge', async () => {
    assert.deepEqual(JSON.parse(await hingePlugin('is_available', '{}')), { ok: true, data: false })
    assert.deepEqual(JSON.parse(await hingePlugin('get_hinge', '{}')), { ok: true, data: null })
  })
})
