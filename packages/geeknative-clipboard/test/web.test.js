import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { clipboardPlugin } from '../web/index.js'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await clipboardPlugin('paste', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /paste/)
  })

  test('a call during server rendering returns an envelope', async () => {
    await withHost(() => {
      setNavigator(undefined)
    }, async () => {
      const body = JSON.parse(await clipboardPlugin('get_string', '{}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'unavailable')
    })
  })

  test('url methods and clipboard observation are unavailable', async () => {
    for (const method of ['get_url', 'has_url', 'take_clipboard_events']) {
      const body = JSON.parse(await clipboardPlugin(method, '{}'))
      assert.equal(body.ok, false, method)
      assert.equal(body.code, 'unavailable', method)
    }
    const setUrl = JSON.parse(await clipboardPlugin('set_url', '{"url":"https://example.com"}'))
    assert.equal(setUrl.ok, false)
    assert.equal(setUrl.code, 'unavailable')
    const badUrl = JSON.parse(await clipboardPlugin('set_url', '{"url":"not a url"}'))
    assert.equal(badUrl.code, 'invalid_argument')
  })

  test('set_string and get_string round trip plain text', async () => {
    let written = ''
    await withHost(() => {
      setNavigator({
        clipboard: {
          async writeText(text) {
            written = text
          },
          async readText() {
            return written
          },
          async read() {
            return [{
              types: ['text/plain'],
              async getType() {
                return new Blob([written], { type: 'text/plain' })
              },
            }]
          },
        },
      })
    }, async () => {
      assert.deepEqual(JSON.parse(await clipboardPlugin('set_string', '{"text":"hello"}')), {
        ok: true,
        data: true,
      })
      assert.equal(written, 'hello')
      assert.deepEqual(JSON.parse(await clipboardPlugin('get_string', '{}')), {
        ok: true,
        data: 'hello',
      })
      assert.deepEqual(JSON.parse(await clipboardPlugin('has_string', '{}')), {
        ok: true,
        data: true,
      })
    })
  })

  test('a denied read is permission_denied', async () => {
    await withHost(() => {
      setNavigator({
        clipboard: {
          async readText() {
            const error = new Error('denied')
            error.name = 'NotAllowedError'
            throw error
          },
          async read() {
            const error = new Error('denied')
            error.name = 'NotAllowedError'
            throw error
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await clipboardPlugin('get_string', '{"preferred_format":"plain_text"}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'permission_denied')
      assert.equal(body.message, 'User denied permission to access clipboard')
    })
  })

  test('plain text falls back to execCommand when writeText fails', async () => {
    /** @type {string | undefined} */
    let copied
    const previousDocument = globalThis.document
    globalThis.document = {
      body: {
        appendChild() {},
        removeChild() {},
      },
      createElement() {
        return { value: '', select() {} }
      },
      execCommand(command) {
        assert.equal(command, 'copy')
        copied = 'hello'
        return true
      },
    }
    try {
      await withHost(() => {
        setNavigator({
          clipboard: {
            async writeText() {
              throw new Error('blocked')
            },
          },
        })
      }, async () => {
        assert.deepEqual(JSON.parse(await clipboardPlugin('set_string', '{"text":"hello"}')), {
          ok: true,
          data: true,
        })
        assert.equal(copied, 'hello')
      })
    } finally {
      if (previousDocument === undefined) delete globalThis.document
      else globalThis.document = previousDocument
    }
  })

  test('get_image returns a png data url and its size', async () => {
    const bytes = Buffer.from(PNG, 'base64')
    await withHost(() => {
      setNavigator({
        clipboard: {
          async read() {
            return [{
              types: ['image/png'],
              async getType() {
                return new Blob([bytes], { type: 'image/png' })
              },
            }]
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await clipboardPlugin('get_image', '{"format":"png","jpeg_quality":1}'))
      assert.equal(body.ok, true)
      assert.equal(body.data.data, `data:image/png;base64,${PNG}`)
      assert.deepEqual(body.data.size, { width: 1, height: 1 })
      assert.deepEqual(JSON.parse(await clipboardPlugin('has_image', '{}')), { ok: true, data: true })
    })
  })

  test('a jpeg quality outside 0 to 1 is rejected', async () => {
    const body = JSON.parse(await clipboardPlugin('get_image', '{"format":"jpeg","jpeg_quality":2}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_argument')
    assert.equal(body.message, 'jpeg_quality must be between 0 and 1')
  })

  test('html is written as a clipboard item', async () => {
    /** @type {{ items?: Record<string, Blob> } | undefined} */
    let item
    class Item {
      /** @param {Record<string, Blob>} items */
      constructor(items) {
        item = { items }
        this.types = Object.keys(items)
      }
    }
    const previous = globalThis.ClipboardItem
    globalThis.ClipboardItem = Item
    try {
      await withHost(() => {
        setNavigator({
          clipboard: {
            async write(items) {
              assert.equal(items.length, 1)
            },
          },
        })
      }, async () => {
        const body = JSON.parse(await clipboardPlugin('set_string', '{"text":"<b>hi</b>","input_format":"html"}'))
        assert.equal(body.ok, true)
        assert.equal(body.data, true)
        assert.equal(await item.items['text/html'].text(), '<b>hi</b>')
        assert.equal(await item.items['text/plain'].text(), 'hi')
      })
    } finally {
      if (previous === undefined) delete globalThis.ClipboardItem
      else globalThis.ClipboardItem = previous
    }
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
    else delete globalThis.navigator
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
