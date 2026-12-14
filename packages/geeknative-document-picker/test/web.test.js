import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { documentPickerPlugin } from '../web/index.js'

const anyFile = JSON.stringify({ types: [], multiple: false, copy_to_cache: true })

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await documentPickerPlugin('open', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /open/)
  })

  test('server rendering has no dialog', async () => {
    const launch = JSON.parse(await documentPickerPlugin('pick', anyFile))
    assert.equal(launch.ok, false)
    assert.equal(launch.code, 'unavailable')
  })

  test('a broken payload cannot be read', async () => {
    await withDocument(() => {}, async () => {
      const body = JSON.parse(await documentPickerPlugin('pick', 'not-json'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'unavailable')
    })
  })

  test('the file dialog returns one document and sets accept from the type list', async () => {
    /** @type {ReturnType<typeof fakeInput>} */
    let input
    await withDocument((element) => {
      input = element
    }, async () => {
      const pending = documentPickerPlugin('pick', JSON.stringify({
        types: ['application/pdf', '.txt'],
        multiple: true,
        copy_to_cache: true,
      }))
      assert.equal(input.accept, 'application/pdf,.txt')
      assert.equal(input.multiple, true)
      const file = new File([Uint8Array.from([1, 2, 3, 4])], 'notes.pdf', { type: 'application/pdf' })
      input.files = [file]
      input.listeners.change()
      const body = JSON.parse(await pending)
      assert.equal(body.ok, true)
      assert.equal(body.data.canceled, false)
      assert.equal(body.data.assets.length, 1)
      assert.equal(body.data.assets[0].name, 'notes.pdf')
      assert.equal(body.data.assets[0].mime_type, 'application/pdf')
      assert.equal(body.data.assets[0].size, 4)
      assert.match(body.data.assets[0].uri, /^(blob:|data:)/)
    })
  })

  test('cancel leaves an empty asset list', async () => {
    /** @type {ReturnType<typeof fakeInput>} */
    let input
    await withDocument((element) => {
      input = element
    }, async () => {
      const pending = documentPickerPlugin('pick', anyFile)
      input.listeners.cancel()
      const body = JSON.parse(await pending)
      assert.deepEqual(body.data, { canceled: true, assets: [] })
    })
  })
})

/**
 * @param {(input: ReturnType<typeof fakeInput>) => void} capture
 * @param {() => Promise<void>} run
 */
async function withDocument(capture, run) {
  const previousDocument = globalThis.document
  globalThis.document = /** @type {any} */ ({
    createElement() {
      const input = fakeInput()
      capture(input)
      return input
    },
  })
  try {
    await run()
  } finally {
    globalThis.document = previousDocument
  }
}

function fakeInput() {
  return {
    type: '',
    accept: '',
    multiple: false,
    files: /** @type {File[]} */ ([]),
    listeners: /** @type {Record<string, () => void>} */ ({}),
    addEventListener(name, fn) {
      this.listeners[name] = fn
    },
    click() {},
  }
}
