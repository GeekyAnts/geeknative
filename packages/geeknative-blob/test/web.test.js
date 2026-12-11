import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { blobPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await blobPlugin('watch', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /watch/)
  })

  test('omitted parts make an empty blob', async () => {
    await withBlob({}, (blob) => {
      assert.equal(blob.size, 0)
      assert.equal(blob.mime_type, '')
    })
  })

  test('null parts and a non-array are type errors', async () => {
    const missing = JSON.parse(await blobPlugin('create', JSON.stringify({ parts: null })))
    assert.equal(missing.ok, false)
    assert.equal(missing.code, 'type_error')
    const object = JSON.parse(await blobPlugin('create', JSON.stringify({ parts: { text: 'Hi' } })))
    assert.equal(object.ok, false)
    assert.equal(object.code, 'type_error')
  })

  test('a text part is utf-8 and the type is lowercased', async () => {
    await withBlob({ parts: [{ text: 'Hi' }], type: 'Text/Plain', endings: 'transparent' }, async (blob) => {
      assert.equal(blob.size, 2)
      assert.equal(blob.mime_type, 'text/plain')
      assert.equal(await text(blob.id), 'Hi')
      assert.equal(await bytes(blob.id), 'SGk=')
    })
  })

  test('a type with a control character or a non-ascii character is empty', async () => {
    await withBlob({ parts: [{ text: 'Hi' }], type: 'text/plain\n' }, (blob) => {
      assert.equal(blob.mime_type, '')
    })
    await withBlob({ parts: [], type: 'café' }, (blob) => {
      assert.equal(blob.mime_type, '')
    })
  })

  test('native endings turn cr and crlf into lf', async () => {
    await withBlob({ parts: [{ text: 'a\r\nb\rc' }], endings: 'native' }, async (blob) => {
      assert.equal(await text(blob.id), 'a\nb\nc')
      assert.equal(blob.size, 5)
    })
  })

  test('transparent endings keep cr', async () => {
    await withBlob({ parts: [{ text: 'a\r\nb' }], endings: 'transparent' }, async (blob) => {
      assert.equal(await text(blob.id), 'a\r\nb')
    })
  })

  test('a bad endings value is a type error', async () => {
    const body = JSON.parse(await blobPlugin('create', JSON.stringify({ parts: [], endings: 'crlf' })))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'type_error')
    assert.match(body.message, /crlf/)
    assert.match(body.message, /native/)
  })

  test('text, bytes, and a nested blob concatenate', async () => {
    await withBlob({ parts: [{ text: 'C' }] }, async (nested) => {
      await withBlob({
        parts: [{ text: 'A' }, { base64: 'Qg==' }, { blob: nested.id }],
        endings: 'transparent',
      }, async (blob) => {
        assert.equal(blob.size, 3)
        assert.equal(await text(blob.id), 'ABC')
      })
    })
  })

  test('slice uses relative indexes and a normalized type', async () => {
    await withBlob({ parts: [{ text: 'Hello' }], type: 'text/plain' }, async (blob) => {
      const middle = await sliced(blob.id, { start: 0, end: 4, type: 'Text/HTML' })
      assert.equal(middle.mime_type, 'text/html')
      assert.equal(await text(middle.id), 'Hell')
      const tail = await sliced(blob.id, { start: -2 })
      assert.equal(tail.mime_type, '')
      assert.equal(await text(tail.id), 'lo')
      const empty = await sliced(blob.id, { start: 4, end: 1 })
      assert.equal(empty.size, 0)
      assert.equal(await text(empty.id), '')
      assert.equal(await text(blob.id), 'Hello')
      await release(middle.id)
      await release(tail.id)
      await release(empty.id)
    })
  })

  test('invalid utf-8 becomes the replacement character', async () => {
    await withBlob({ parts: [{ base64: '/w==' }] }, async (blob) => {
      assert.equal(await text(blob.id), '\uFFFD')
    })
  })

  test('bad base64 and a missing nested blob fail before storing', async () => {
    const bad = JSON.parse(await blobPlugin('create', JSON.stringify({ parts: [{ base64: '!!!!' }] })))
    assert.equal(bad.ok, false)
    assert.equal(bad.code, 'invalid_argument')
    const missing = JSON.parse(await blobPlugin('create', JSON.stringify({ parts: [{ blob: 'missing' }] })))
    assert.equal(missing.ok, false)
    assert.equal(missing.code, 'not_found')
  })

  test('release then text or slice is not_found', async () => {
    const created = JSON.parse(await blobPlugin('create', JSON.stringify({ parts: [{ text: 'Hi' }] })))
    const id = created.data.id
    assert.equal(JSON.parse(await blobPlugin('release', JSON.stringify({ id }))).ok, true)
    const again = JSON.parse(await blobPlugin('text', JSON.stringify({ id })))
    assert.equal(again.ok, false)
    assert.equal(again.code, 'not_found')
    const sliced = JSON.parse(await blobPlugin('slice', JSON.stringify({ id, start: 0 })))
    assert.equal(sliced.code, 'not_found')
  })
})

/**
 * @param {Record<string, unknown>} payload
 * @param {(blob: { id: string, size: number, mime_type: string }) => Promise<void> | void} run
 */
async function withBlob(payload, run) {
  const created = JSON.parse(await blobPlugin('create', JSON.stringify(payload)))
  assert.equal(created.ok, true)
  try {
    await run(created.data)
  } finally {
    await blobPlugin('release', JSON.stringify({ id: created.data.id }))
  }
}

/** @param {string} id */
async function text(id) {
  const body = JSON.parse(await blobPlugin('text', JSON.stringify({ id })))
  assert.equal(body.ok, true)
  return body.data
}

/** @param {string} id */
async function bytes(id) {
  const body = JSON.parse(await blobPlugin('bytes', JSON.stringify({ id })))
  assert.equal(body.ok, true)
  return body.data
}

/**
 * @param {string} id
 * @param {Record<string, unknown>} range
 */
async function sliced(id, range) {
  const body = JSON.parse(await blobPlugin('slice', JSON.stringify({ id, ...range })))
  assert.equal(body.ok, true)
  return body.data
}

/** @param {string} id */
async function release(id) {
  const body = JSON.parse(await blobPlugin('release', JSON.stringify({ id })))
  assert.equal(body.ok, true)
}
