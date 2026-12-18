import assert from 'node:assert/strict'
import test from 'node:test'
import { sharingPlugin } from '../web/index.js'

test('an unknown method is an error envelope', async () => {
  const body = JSON.parse(await sharingPlugin('draft', '{}'))
  assert.equal(body.ok, false)
  assert.equal(body.code, 'method_not_found')
  assert.match(body.message, /draft/)
})

test('server render reports sharing unavailable without throwing', async () => {
  const previous = globalThis.navigator
  delete globalThis.navigator
  try {
    assert.deepEqual(JSON.parse(await sharingPlugin('is_available', '{}')), { ok: true, data: false })
    const shared = JSON.parse(await sharingPlugin('share', JSON.stringify({ url: 'https://example.com/a.png' })))
    assert.equal(shared.ok, false)
    assert.equal(shared.code, 'unavailable')
  } finally {
    if (previous === undefined) delete globalThis.navigator
    else globalThis.navigator = previous
  }
})

test('share posts the url and dialog title', async () => {
  const previous = globalThis.navigator
  const calls = []
  globalThis.navigator = {
    share: async (data) => {
      calls.push(data)
    },
  }
  try {
    const body = JSON.parse(await sharingPlugin('share', JSON.stringify({
      url: 'https://example.com/a.png',
      dialog_title: 'Share image',
    })))
    assert.deepEqual(body, { ok: true, data: null })
    assert.deepEqual(calls, [{ url: 'https://example.com/a.png', title: 'Share image' }])
    assert.deepEqual(JSON.parse(await sharingPlugin('is_available', '{}')), { ok: true, data: true })
  } finally {
    if (previous === undefined) delete globalThis.navigator
    else globalThis.navigator = previous
  }
})

test('a local file is unavailable on web', async () => {
  const previous = globalThis.navigator
  globalThis.navigator = { share: async () => {} }
  try {
    const body = JSON.parse(await sharingPlugin('share', JSON.stringify({ url: 'file:///tmp/a.png' })))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'unavailable')
  } finally {
    if (previous === undefined) delete globalThis.navigator
    else globalThis.navigator = previous
  }
})

test('dismissing the sheet is cancelled and a blocked gesture is not allowed', async () => {
  const previous = globalThis.navigator
  try {
    globalThis.navigator = {
      share: async () => {
        const error = new Error('aborted')
        error.name = 'AbortError'
        throw error
      },
    }
    const cancelled = JSON.parse(await sharingPlugin('share', JSON.stringify({ url: 'https://example.com/a.png' })))
    assert.equal(cancelled.ok, false)
    assert.equal(cancelled.code, 'cancelled')

    globalThis.navigator = {
      share: async () => {
        const error = new Error('blocked')
        error.name = 'NotAllowedError'
        throw error
      },
    }
    const blocked = JSON.parse(await sharingPlugin('share', JSON.stringify({ url: 'https://example.com/a.png' })))
    assert.equal(blocked.ok, false)
    assert.equal(blocked.code, 'not_allowed')
  } finally {
    if (previous === undefined) delete globalThis.navigator
    else globalThis.navigator = previous
  }
})
