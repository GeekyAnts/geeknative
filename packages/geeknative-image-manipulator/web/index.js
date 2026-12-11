/**
 * Host plugin for `geeknative_image_manipulator`. One function, same JSON envelope as a native module.
 * The browser path decodes with `Image` and canvas, then applies the same action order as the other hosts.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function imageManipulatorPlugin(method, payloadJson) {
  if (method !== 'manipulate') return err('method_not_found', `Unknown image_manipulator method '${method}'`)
  let payload
  try {
    payload = JSON.parse(payloadJson)
  } catch {
    return err('invalid_source', 'The image could not be read')
  }
  try {
    const decoded = await decodeSource(payload.uri)
    const transformed = applyImageActions(decoded, Array.isArray(payload.actions) ? payload.actions : [])
    const saved = encodeImage(transformed, payload.save ?? {})
    return ok(saved)
  } catch (error) {
    const code = error && typeof error.code === 'string' ? error.code : 'invalid_source'
    const message = error && typeof error.message === 'string' ? error.message : 'The image could not be changed'
    return err(code, message)
  }
}

/**
 * Applies resize, rotate, flip, and crop in order. `pixels` is RGBA, row by row.
 * @param {{ width: number, height: number, pixels: ArrayLike<number> }} image
 * @param {Array<Record<string, unknown>>} actions
 */
export function applyImageActions(image, actions) {
  let current = {
    width: image.width,
    height: image.height,
    pixels: Uint8ClampedArray.from(image.pixels),
  }
  for (const action of actions) current = applyOne(current, action)
  return current
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {Record<string, unknown>} action
 */
function applyOne(image, action) {
  switch (action.op) {
    case 'resize':
      return resize(image, action.width, action.height)
    case 'rotate':
      return rotate(image, Number(action.degrees) || 0)
    case 'flip':
      return flip(image, action.axis)
    case 'crop':
      return crop(image, action)
    default:
      throw { code: 'invalid_action', message: `Unknown action '${action.op}'` }
  }
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {unknown} width
 * @param {unknown} height
 */
function resize(image, width, height) {
  const nextWidth = finite(width)
  const nextHeight = finite(height)
  if (nextWidth == null && nextHeight == null) {
    throw { code: 'invalid_action', message: 'A resize needs a width or a height' }
  }
  const widthOut = nextWidth ?? Math.max(1, Math.round(image.width * (nextHeight / image.height)))
  const heightOut = nextHeight ?? Math.max(1, Math.round(image.height * (nextWidth / image.width)))
  if (widthOut < 1 || heightOut < 1) throw { code: 'invalid_action', message: 'A resize needs a positive size' }
  const pixels = new Uint8ClampedArray(widthOut * heightOut * 4)
  for (let y = 0; y < heightOut; y += 1) {
    for (let x = 0; x < widthOut; x += 1) {
      const sourceX = Math.min(image.width - 1, Math.floor(x * image.width / widthOut))
      const sourceY = Math.min(image.height - 1, Math.floor(y * image.height / heightOut))
      copyPixel(image, sourceX, sourceY, pixels, (y * widthOut + x) * 4)
    }
  }
  return { width: widthOut, height: heightOut, pixels }
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {number} degrees
 */
function rotate(image, degrees) {
  const turns = ((degrees % 360) + 360) % 360
  if (turns === 0) return image
  if (turns === 90 || turns === 180 || turns === 270) return rotateSteps(image, turns)
  const radians = turns * Math.PI / 180
  const sine = Math.abs(Math.sin(radians))
  const cosine = Math.abs(Math.cos(radians))
  const width = Math.max(1, Math.round(image.width * cosine + image.height * sine))
  const height = Math.max(1, Math.round(image.width * sine + image.height * cosine))
  const pixels = new Uint8ClampedArray(width * height * 4)
  const centerX = image.width / 2
  const centerY = image.height / 2
  const nextCenterX = width / 2
  const nextCenterY = height / 2
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - nextCenterX
      const dy = y - nextCenterY
      const sourceX = Math.round(cos * dx + sin * dy + centerX)
      const sourceY = Math.round(-sin * dx + cos * dy + centerY)
      if (sourceX < 0 || sourceY < 0 || sourceX >= image.width || sourceY >= image.height) continue
      copyPixel(image, sourceX, sourceY, pixels, (y * width + x) * 4)
    }
  }
  return { width, height, pixels }
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {number} degrees
 */
function rotateSteps(image, degrees) {
  const width = degrees === 180 ? image.width : image.height
  const height = degrees === 180 ? image.height : image.width
  const pixels = new Uint8ClampedArray(image.pixels.length)
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let nextX = x
      let nextY = y
      if (degrees === 90) {
        nextX = image.height - 1 - y
        nextY = x
      } else if (degrees === 180) {
        nextX = image.width - 1 - x
        nextY = image.height - 1 - y
      } else {
        nextX = y
        nextY = image.width - 1 - x
      }
      copyPixel(image, x, y, pixels, (nextY * width + nextX) * 4)
    }
  }
  return { width, height, pixels }
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {unknown} axis
 */
function flip(image, axis) {
  if (axis !== 'horizontal' && axis !== 'vertical') {
    throw { code: 'invalid_action', message: 'A flip axis is horizontal or vertical' }
  }
  const pixels = new Uint8ClampedArray(image.pixels.length)
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const nextX = axis === 'horizontal' ? image.width - 1 - x : x
      const nextY = axis === 'vertical' ? image.height - 1 - y : y
      copyPixel(image, x, y, pixels, (nextY * image.width + nextX) * 4)
    }
  }
  return { width: image.width, height: image.height, pixels }
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {Record<string, unknown>} action
 */
function crop(image, action) {
  const originX = number(action.origin_x)
  const originY = number(action.origin_y)
  const width = number(action.width)
  const height = number(action.height)
  if (originX < 0 || originY < 0 || width < 1 || height < 1 || originX + width > image.width || originY + height > image.height) {
    throw { code: 'invalid_crop', message: 'The crop leaves the image' }
  }
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      copyPixel(image, originX + x, originY + y, pixels, (y * width + x) * 4)
    }
  }
  return { width, height, pixels }
}

/**
 * @param {{ width: number, pixels: Uint8ClampedArray }} image
 * @param {number} x
 * @param {number} y
 * @param {Uint8ClampedArray} target
 * @param {number} offset
 */
function copyPixel(image, x, y, target, offset) {
  const start = (y * image.width + x) * 4
  target[offset] = image.pixels[start]
  target[offset + 1] = image.pixels[start + 1]
  target[offset + 2] = image.pixels[start + 2]
  target[offset + 3] = image.pixels[start + 3]
}

/** @param {unknown} value */
function finite(value) {
  if (value == null) return null
  const number = Number(value)
  return Number.isFinite(number) ? Math.round(number) : null
}

/** @param {unknown} value */
function number(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed) : NaN
}

/** @param {unknown} uri */
async function decodeSource(uri) {
  if (typeof uri !== 'string' || uri.length === 0) {
    throw { code: 'invalid_source', message: 'The image could not be read' }
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw { code: 'invalid_source', message: 'The image could not be read' }
  }
  const image = await loadImage(uri)
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d')
  if (!context) throw { code: 'invalid_source', message: 'The image could not be read' }
  context.drawImage(image, 0, 0)
  const data = context.getImageData(0, 0, image.width, image.height)
  return { width: image.width, height: image.height, pixels: data.data }
}

/** @param {string} uri */
function loadImage(uri) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject({ code: 'invalid_source', message: 'The image could not be read' })
    image.src = uri
  })
}

/**
 * @param {{ width: number, height: number, pixels: Uint8ClampedArray }} image
 * @param {Record<string, unknown>} save
 */
function encodeImage(image, save) {
  const format = save.format === 'png' || save.format === 'webp' ? save.format : 'jpeg'
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg'
  const compress = typeof save.compress === 'number' && Number.isFinite(save.compress) ? Math.min(1, Math.max(0, save.compress)) : 1
  if (typeof document === 'undefined') throw { code: 'invalid_source', message: 'The image could not be saved' }
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d')
  if (!context) throw { code: 'invalid_source', message: 'The image could not be saved' }
  const data = context.createImageData(image.width, image.height)
  data.data.set(image.pixels)
  context.putImageData(data, 0, 0)
  const dataUrl = canvas.toDataURL(mime, compress)
  const base64 = dataUrl.split(',')[1]
  if (!base64) throw { code: 'invalid_action', message: 'The image could not be saved' }
  return {
    uri: dataUrl,
    width: image.width,
    height: image.height,
    mime_type: mime,
    base64,
  }
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
