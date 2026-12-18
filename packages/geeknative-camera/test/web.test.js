import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cameraPlugin } from '../web/index.js'

const jpegBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])

describe('web host', { concurrency: false }, () => {
test('an unknown method is an error envelope', async () => {
  const body = JSON.parse(await cameraPlugin('take_video', '{}'))
  assert.equal(body.ok, false)
  assert.equal(body.code, 'method_not_found')
  assert.match(body.message, /take_video/)
})

test('capture during server rendering has no document', async () => {
  await withHost(() => {
    delete globalThis.document
  }, async () => {
    const body = JSON.parse(await cameraPlugin('capture_photo', '{"facing":"back"}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'camera_unavailable')
  })
})

test('permission follows the Permissions API when a camera exists', async () => {
  await withHost(() => {
    setNavigator({
      userAgent: 'Mozilla/5.0',
      maxTouchPoints: 0,
      mediaDevices: { getUserMedia() {} },
      permissions: {
        async query() {
          return { state: 'granted' }
        },
      },
    })
  }, async () => {
    assert.deepEqual(JSON.parse(await cameraPlugin('request_permission', '{}')), {
      ok: true,
      data: 'granted',
    })
  })
})

test('permission is denied when the page cannot open a camera', async () => {
  await withHost(() => {
    setNavigator({ userAgent: 'Mozilla/5.0', maxTouchPoints: 0 })
    globalThis.window = undefined
  }, async () => {
    assert.deepEqual(JSON.parse(await cameraPlugin('get_permission', '{}')), {
      ok: true,
      data: 'denied',
    })
  })
})

test('a phone opens the device camera and keeps its JPEG', async () => {
  /** @type {{ capture: string } | undefined} */
  let input
  await withHost(() => {
    input = installDocument({
      userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36',
      onClick(element) {
        element.files = [new Blob([jpegBytes], { type: 'image/jpeg' })]
        element.listeners.change()
      },
    })
    globalThis.createImageBitmap = async () => ({ width: 4032, height: 3024, close() {} })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('capture_photo', '{"facing":"back"}'))
    assert.equal(body.ok, true)
    assert.equal(body.data.mime_type, 'image/jpeg')
    assert.equal(body.data.width, 4032)
    assert.equal(body.data.height, 3024)
    assert.equal(body.data.base64, Buffer.from(jpegBytes).toString('base64'))
    assert.equal(input.capture, 'environment')
  })
})

test('the front camera asks the device camera for the user lens', async () => {
  /** @type {{ capture: string } | undefined} */
  let input
  await withHost(() => {
    input = installDocument({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      onClick(element) {
        element.files = [new Blob([jpegBytes], { type: '' })]
        element.listeners.change()
      },
    })
    globalThis.createImageBitmap = async () => ({ width: 100, height: 200, close() {} })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('capture_photo', '{"facing":"front"}'))
    assert.equal(body.ok, true)
    assert.equal(body.data.width, 100)
    assert.equal(body.data.height, 200)
    assert.equal(input.capture, 'user')
  })
})

test('dismissing the device camera is a cancelled error', async () => {
  await withHost(() => {
    installDocument({
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      onClick(element) {
        element.listeners.cancel()
      },
    })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('capture_photo', '{"facing":"back"}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'cancelled')
  })
})

test('a desktop browser takes a still at the camera photo size', async () => {
  /** @type {Record<string, unknown> | undefined} */
  let constraints
  /** @type {Record<string, unknown> | undefined} */
  let applied
  await withHost(() => {
    globalThis.window = { matchMedia: () => ({ matches: false }) }
    globalThis.document = { body: {} }
    setNavigator({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      maxTouchPoints: 0,
      mediaDevices: {
        async getUserMedia(requested) {
          constraints = requested
          return {
            getVideoTracks: () => [track],
            getTracks: () => [track],
          }
        },
      },
    })
    const track = {
      getCapabilities: () => ({
        width: { max: 1920 },
        height: { max: 1080 },
        focusMode: ['continuous'],
      }),
      async applyConstraints(next) {
        applied = next
      },
      stop() {},
    }
    globalThis.ImageCapture = class {
      async getPhotoCapabilities() {
        return {
          imageWidth: { max: 4032 },
          imageHeight: { max: 3024 },
          fillLightMode: ['auto', 'off'],
        }
      }

      async takePhoto(settings) {
        assert.equal(settings.imageWidth, 4032)
        assert.equal(settings.imageHeight, 3024)
        assert.equal(settings.fillLightMode, 'auto')
        return new Blob([jpegBytes], { type: 'image/jpeg' })
      }
    }
    globalThis.createImageBitmap = async () => ({ width: 4032, height: 3024, close() {} })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('capture_photo', '{"facing":"front"}'))
    assert.equal(body.ok, true)
    assert.equal(body.data.base64, Buffer.from(jpegBytes).toString('base64'))
    assert.deepEqual(constraints.video.facingMode, { ideal: 'user' })
    assert.deepEqual(applied.width, { ideal: 1920 })
    assert.deepEqual(applied.advanced, [{ focusMode: 'continuous' }])
  })
})

test('a phone records with the device camera', async () => {
  /** @type {{ accept: string, capture: string } | undefined} */
  let input
  const clip = new Blob([Uint8Array.from([1, 2, 3])], { type: 'video/mp4' })
  await withHost(() => {
    globalThis.URL.createObjectURL = () => 'blob:clip'
    input = installDocument({
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      onClick(element) {
        element.files = [clip]
        element.listeners.change()
      },
    })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('record_video', '{"facing":"front","max_duration_seconds":8,"quality":"low"}'))
    assert.equal(body.ok, true)
    assert.equal(body.data.mime_type, 'video/mp4')
    assert.equal(body.data.uri, 'blob:clip')
    assert.equal(input.accept, 'video/*')
    assert.equal(input.capture, 'user')
  })
})

test('a desktop browser records from the webcam until the duration limit', async () => {
  /** @type {Record<string, unknown> | undefined} */
  let constraints
  await withHost(() => {
    globalThis.window = {
      matchMedia: () => ({ matches: false }),
      setTimeout(fn) { fn() },
    }
    globalThis.document = {
      body: {},
      createElement() {
        return {
          play() {},
          set src(_value) { this.onloadedmetadata?.() },
        }
      },
    }
    const track = { stop() {}, getSettings: () => ({ width: 1280, height: 720 }) }
    setNavigator({
      userAgent: 'Mozilla/5.0 (Macintosh)',
      maxTouchPoints: 0,
      mediaDevices: {
        async getUserMedia(requested) {
          constraints = requested
          return { getVideoTracks: () => [track], getTracks: () => [track] }
        },
      },
    })
    globalThis.MediaRecorder = class {
      constructor(_stream, options) {
        this.mimeType = options?.mimeType || 'video/webm'
        this.state = 'inactive'
      }
      start() { this.state = 'recording' }
      stop() {
        this.state = 'inactive'
        this.dispatchEvent({ type: 'dataavailable', data: new Blob([Uint8Array.from([9])], { type: this.mimeType }) })
        this.dispatchEvent({ type: 'stop' })
      }
      addEventListener(name, fn) {
        this.listeners = this.listeners || {}
        this.listeners[name] = fn
      }
      dispatchEvent(event) {
        this.listeners?.[event.type]?.(event)
      }
      static isTypeSupported(type) { return type === 'video/webm' }
    }
    globalThis.URL.createObjectURL = () => 'blob:webcam'
  }, async () => {
    const body = JSON.parse(await cameraPlugin('record_video', '{"facing":"back","max_duration_seconds":2,"quality":"high"}'))
    assert.equal(body.ok, true)
    assert.equal(body.data.mime_type, 'video/webm')
    assert.equal(body.data.uri, 'blob:webcam')
    assert.equal(body.data.duration_ms, 2000)
    assert.equal(constraints.audio, true)
    assert.deepEqual(constraints.video.facingMode, { ideal: 'environment' })
  })
})

test('a phone scan reads the first barcode from the still', async () => {
  /** @type {{ formats?: string[] } | undefined} */
  let constructed
  await withHost(() => {
    globalThis.BarcodeDetector = class {
      constructor(options) { constructed = options }
      async detect() {
        return [{ rawValue: 'https://example.test/item', format: 'qr_code' }]
      }
    }
    installDocument({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      onClick(element) {
        element.files = [new Blob([jpegBytes], { type: 'image/jpeg' })]
        element.listeners.change()
      },
    })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('scan_barcode', '{"facing":"back","types":["qr"]}'))
    assert.equal(body.ok, true)
    assert.equal(body.data.type, 'qr')
    assert.equal(body.data.value, 'https://example.test/item')
    assert.deepEqual(constructed.formats, ['qr_code'])
  })
})

test('a still with no barcode is not_found', async () => {
  await withHost(() => {
    globalThis.BarcodeDetector = class {
      async detect() { return [] }
    }
    installDocument({
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      onClick(element) {
        element.files = [new Blob([jpegBytes], { type: 'image/jpeg' })]
        element.listeners.change()
      },
    })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('scan_barcode', '{"facing":"back","types":[]}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'not_found')
  })
})

test('a browser without BarcodeDetector cannot scan', async () => {
  await withHost(() => {
    delete globalThis.BarcodeDetector
    globalThis.window = { matchMedia: () => ({ matches: false }) }
    globalThis.document = { body: {} }
    setNavigator({ userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 0 })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('scan_barcode', '{"facing":"back","types":["qr"]}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'unavailable')
  })
})

test('an unknown barcode type is rejected', async () => {
  await withHost(() => {
    globalThis.BarcodeDetector = class { async detect() { return [] } }
    globalThis.window = { matchMedia: () => ({ matches: false }) }
    globalThis.document = { body: {} }
    setNavigator({ userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 0 })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('scan_barcode', '{"facing":"back","types":["nope"]}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_payload')
  })
})

test('a denied webcam permission stays permission_denied', async () => {
  await withHost(() => {
    globalThis.window = { matchMedia: () => ({ matches: false }) }
    globalThis.document = { body: {} }
    setNavigator({
      userAgent: 'Mozilla/5.0 (Macintosh)',
      maxTouchPoints: 0,
      mediaDevices: {
        getUserMedia() {
          const error = new Error('denied')
          error.name = 'NotAllowedError'
          throw error
        },
      },
    })
  }, async () => {
    const body = JSON.parse(await cameraPlugin('capture_photo', '{"facing":"back"}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'permission_denied')
    assert.equal(body.message, 'denied')
  })
})
})

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

/**
 * @param {() => void} install
 * @param {() => Promise<void>} run
 */
async function withHost(install, run) {
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    ImageCapture: globalThis.ImageCapture,
    createImageBitmap: globalThis.createImageBitmap,
    MediaRecorder: globalThis.MediaRecorder,
    BarcodeDetector: globalThis.BarcodeDetector,
    createObjectURL: globalThis.URL?.createObjectURL,
  }
  install()
  try {
    await run()
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete globalThis[key]
      else globalThis[key] = saved[key]
    }
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    if (globalThis.URL) {
      if (saved.createObjectURL) globalThis.URL.createObjectURL = saved.createObjectURL
      else delete globalThis.URL.createObjectURL
    }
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

/**
 * @param {{ userAgent: string, onClick: (element: FakeInput) => void }} options
 */
function installDocument(options) {
  /** @type {FakeInput} */
  const input = {
    type: '',
    accept: '',
    capture: '',
    style: {},
    files: null,
    listeners: {},
    addEventListener(name, fn) {
      this.listeners[name] = fn
    },
    remove() {},
    click() {
      options.onClick(this)
    },
  }
  globalThis.document = {
    body: { appendChild() {} },
    hasFocus: () => true,
    visibilityState: 'visible',
    createElement(tag) {
      if (tag === 'input') return input
      throw new Error(`unexpected element ${tag}`)
    },
    addEventListener() {},
  }
  globalThis.window = {
    setTimeout,
    clearTimeout,
    addEventListener() {},
    matchMedia: () => ({ matches: false }),
  }
  setNavigator({
    userAgent: options.userAgent,
    maxTouchPoints: 1,
    mediaDevices: undefined,
  })
  return input
}
