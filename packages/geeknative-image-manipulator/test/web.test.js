import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { applyImageActions, imageManipulatorPlugin } from '../web/index.js'

const red = [255, 0, 0, 255]
const blue = [0, 0, 255, 255]
const green = [0, 255, 0, 255]
const white = [255, 255, 255, 255]

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await imageManipulatorPlugin('resize', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /resize/)
  })

  test('a missing canvas cannot read the image', async () => {
    const body = JSON.parse(await imageManipulatorPlugin('manipulate', JSON.stringify({
      uri: 'data:image/png;base64,abc',
      actions: [],
      save: { format: 'png', compress: 1 },
    })))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_source')
  })

  test('crop, rotate, and flip a two by two buffer', () => {
    const image = {
      width: 2,
      height: 2,
      pixels: [...red, ...blue, ...green, ...white],
    }
    const cropped = applyImageActions(image, [{ op: 'crop', origin_x: 1, origin_y: 0, width: 1, height: 1 }])
    assert.equal(cropped.width, 1)
    assert.equal(cropped.height, 1)
    assert.deepEqual([...cropped.pixels], blue)

    const wide = { width: 2, height: 1, pixels: [...red, ...blue] }
    const turned = applyImageActions(wide, [{ op: 'rotate', degrees: 90 }])
    assert.equal(turned.width, 1)
    assert.equal(turned.height, 2)
    assert.deepEqual([...turned.pixels.slice(0, 4)], red)
    assert.deepEqual([...turned.pixels.slice(4)], blue)

    const flipped = applyImageActions(wide, [{ op: 'flip', axis: 'horizontal' }])
    assert.deepEqual([...flipped.pixels.slice(0, 4)], blue)
    assert.deepEqual([...flipped.pixels.slice(4)], red)
  })

  test('a crop that leaves the image is invalid_crop', () => {
    assert.throws(
      () => applyImageActions(
        { width: 2, height: 2, pixels: [...red, ...blue, ...green, ...white] },
        [{ op: 'crop', origin_x: 1, origin_y: 1, width: 2, height: 1 }],
      ),
      (error) => error.code === 'invalid_crop',
    )
  })

  test('canvas encode reports the cropped size', async () => {
    await withCanvas(async () => {
      const body = JSON.parse(await imageManipulatorPlugin('manipulate', JSON.stringify({
        uri: 'data:image/png;base64,stub',
        actions: [{ op: 'crop', origin_x: 1, origin_y: 0, width: 1, height: 1 }],
        save: { format: 'jpeg', compress: 0.8 },
      })))
      assert.equal(body.ok, true)
      assert.equal(body.data.width, 1)
      assert.equal(body.data.height, 1)
      assert.equal(body.data.mime_type, 'image/jpeg')
      assert.equal(body.data.base64, 'cropped')
    })
  })
})

/** @param {() => Promise<void>} run */
async function withCanvas(run) {
  const previousDocument = globalThis.document
  const previousImage = globalThis.Image
  globalThis.Image = class {
    constructor() {
      this.width = 2
      this.height = 2
    }

    set src(_value) {
      queueMicrotask(() => this.onload?.())
    }
  }
  globalThis.document = /** @type {any} */ ({
    createElement() {
      return fakeCanvas()
    },
  })
  try {
    await run()
  } finally {
    globalThis.document = previousDocument
    globalThis.Image = previousImage
  }
}

function fakeCanvas() {
  let stored = null
  return {
    width: 0,
    height: 0,
    getContext() {
      return {
        drawImage() {},
        getImageData: (_x, _y, width, height) => ({
          data: Uint8ClampedArray.from([...red, ...blue, ...green, ...white].slice(0, width * height * 4)),
        }),
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData(data) {
          stored = data
        },
      }
    },
    toDataURL() {
      assert.equal(stored.data.length, 4)
      return 'data:image/jpeg;base64,cropped'
    },
  }
}
