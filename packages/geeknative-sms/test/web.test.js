import assert from 'node:assert/strict'
import test from 'node:test'
import { smsPlugin } from '../web/index.js'

test('an unknown method is an error envelope', async () => {
  const body = JSON.parse(await smsPlugin('draft', '{}'))
  assert.equal(body.ok, false)
  assert.equal(body.code, 'method_not_found')
  assert.match(body.message, /draft/)
})

test('the browser cannot open an SMS composer', async () => {
  assert.deepEqual(JSON.parse(await smsPlugin('is_available', '{}')), { ok: true, data: false })
  const sent = JSON.parse(await smsPlugin('send_sms', JSON.stringify({
    addresses: ['555'],
    message: 'Hi',
  })))
  assert.equal(sent.ok, false)
  assert.equal(sent.code, 'unavailable')
})
