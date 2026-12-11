import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { imagePickerPlugin } from '../web/index.js'

const library = JSON.stringify({
  media_types: 'images',
  allows_multiple: false,
  selection_limit: 0,
  quality: 1,
  include_base64: false,
  camera_facing: 'back',
  allows_editing: false,
  aspect_width: null,
  aspect_height: null,
})

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await imagePickerPlugin('crop', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /crop/)
  })

  test('server rendering has no dialog and denies permission', async () => {
    const camera = JSON.parse(await imagePickerPlugin('get_camera_permission', '{}'))
    assert.equal(camera.data, 'denied')
    const libraryPermission = JSON.parse(await imagePickerPlugin('get_media_library_permission', '{}'))
    assert.equal(libraryPermission.data, 'denied')
    const launch = JSON.parse(await imagePickerPlugin('launch_library', library))
    assert.equal(launch.ok, false)
    assert.equal(launch.code, 'unavailable')
  })

  test('camera permission follows the Permissions API', async () => {
    await withDocument(() => {}, async () => {
      setNavigator({
        permissions: {
          async query() {
            return { state: 'granted' }
          },
        },
      })
      assert.deepEqual(JSON.parse(await imagePickerPlugin('request_camera_permission', '{}')), {
        ok: true,
        data: 'granted',
      })
    })
  })

  test('a permissions query that throws stays undetermined', async () => {
    await withDocument(() => {}, async () => {
      setNavigator({
        permissions: {
          async query() {
            throw new Error('unsupported')
          },
        },
      })
      assert.deepEqual(JSON.parse(await imagePickerPlugin('get_camera_permission', '{}')), {
        ok: true,
        data: 'undetermined',
      })
    })
  })

  test('the file dialog returns one image and omits base64 unless asked', async () => {
    /** @type {Record<string, unknown>} */
    let input
    await withDocument((element) => {
      input = element
    }, async () => {
      setImageSize(8, 6)
      const pending = imagePickerPlugin('launch_library', library)
      const file = new File([Uint8Array.from([1, 2, 3, 4])], 'shot.jpg', { type: 'image/jpeg' })
      input.files = [file]
      input.listeners.change()
      const body = JSON.parse(await pending)
      assert.equal(body.ok, true)
      assert.equal(body.data.canceled, false)
      assert.equal(input.accept, 'image/*')
      assert.equal(input.multiple, false)
      assert.equal(body.data.assets[0].file_name, 'shot.jpg')
      assert.equal(body.data.assets[0].width, 8)
      assert.equal(body.data.assets[0].height, 6)
      assert.equal(body.data.assets[0].kind, 'image')
      assert.equal(body.data.assets[0].mime_type, 'image/jpeg')
      assert.equal(body.data.assets[0].base64, null)
      assert.equal(body.data.assets[0].file_size, 4)
    })
  })

  test('cancel is an empty pick, and the camera input captures the facing camera', async () => {
    /** @type {Record<string, unknown>} */
    let input
    await withDocument((element) => {
      input = element
    }, async () => {
      const pending = imagePickerPlugin('launch_camera', JSON.stringify({
        media_types: 'videos',
        allows_multiple: true,
        selection_limit: 2,
        quality: 1,
        include_base64: true,
        camera_facing: 'front',
        allows_editing: true,
      }))
      assert.equal(input.capture, 'user')
      assert.equal(input.accept, 'video/*')
      assert.equal(input.multiple, true)
      input.listeners.cancel()
      const body = JSON.parse(await pending)
      assert.deepEqual(body.data, { canceled: true, assets: [] })
    })
  })

  test('include_base64 returns the file bytes', async () => {
    /** @type {Record<string, unknown>} */
    let input
    await withDocument((element) => {
      input = element
    }, async () => {
      setImageSize(1, 1)
      const pending = imagePickerPlugin('launch_library', JSON.stringify({ ...JSON.parse(library), include_base64: true }))
      input.files = [new File([Uint8Array.from([9, 8, 7])], 'a.png', { type: 'image/png' })]
      input.listeners.change()
      const body = JSON.parse(await pending)
      assert.equal(body.data.assets[0].base64, Buffer.from([9, 8, 7]).toString('base64'))
      assert.equal(body.data.assets[0].kind, 'image')
    })
  })
})

/**
 * @param {(input: ReturnType<typeof fakeInput>) => void} capture
 * @param {() => Promise<void>} run
 */
async function withDocument(capture, run) {
  const previousDocument = globalThis.document
  const previousNavigator = globalThis.navigator
  const previousBitmap = globalThis.createImageBitmap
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
    Object.defineProperty(globalThis, 'navigator', { value: previousNavigator, configurable: true })
    globalThis.createImageBitmap = previousBitmap
  }
}

function fakeInput() {
  return {
    type: '',
    accept: '',
    multiple: false,
    capture: '',
    files: /** @type {File[]} */ ([]),
    listeners: /** @type {Record<string, () => void>} */ ({}),
    addEventListener(name, fn) {
      this.listeners[name] = fn
    },
    click() {},
  }
}

/** @param {number} width @param {number} height */
function setImageSize(width, height) {
  globalThis.createImageBitmap = async () => ({ width, height, close() {} })
}

/** @param {Navigator} navigator */
function setNavigator(navigator) {
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true })
}
