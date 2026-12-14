/**
 * Host plugin for `geeknative_clipboard`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no clipboard, so the call returns an error envelope.
 * URL methods and clipboard observation are unavailable in the browser.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function clipboardPlugin(method, payloadJson) {
  switch (method) {
    case 'get_string':
      return getString(payloadJson)
    case 'set_string':
      return setString(payloadJson)
    case 'has_string':
      return hasType(payloadJson, 'text')
    case 'get_image':
      return getImage(payloadJson)
    case 'set_image':
      return setImage(payloadJson)
    case 'has_image':
      return hasType(payloadJson, 'image')
    case 'get_url':
    case 'has_url':
      return err('unavailable', 'The browser clipboard has no URL type')
    case 'set_url':
      return setUrl(payloadJson)
    case 'take_clipboard_events':
      return err('unavailable', 'The browser cannot observe clipboard changes')
    default:
      return err('method_not_found', `Unknown clipboard method '${method}'`)
  }
}

/**
 * @param {string} payloadJson
 */
async function getString(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return err('invalid_argument', 'clipboard payload is not JSON')
  const format = payload.preferred_format ?? 'plain_text'
  if (format !== 'plain_text' && format !== 'html') {
    return err('invalid_argument', 'preferred_format must be plain_text or html')
  }
  const clipboard = currentClipboard()
  if (!clipboard) return unavailable()
  try {
    if (format === 'html') {
      if (typeof clipboard.read === 'function') {
        const html = await textFromItems(await clipboard.read(), 'text/html')
        if (html) return ok(html)
      }
      if (typeof clipboard.readText !== 'function') return unavailable()
      return ok(await clipboard.readText())
    }
    if (typeof clipboard.readText !== 'function') return unavailable()
    let text = await clipboard.readText()
    if (!text && typeof clipboard.read === 'function') {
      const html = await textFromItems(await clipboard.read(), 'text/html')
      text = htmlToPlain(html ?? '')
    }
    return ok(text ?? '')
  } catch (error) {
    return failure(error, 'paste')
  }
}

/**
 * @param {string} payloadJson
 */
async function setString(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return err('invalid_argument', 'clipboard payload is not JSON')
  if (typeof payload.text !== 'string') return err('invalid_argument', 'text must be a string')
  const format = payload.input_format ?? 'plain_text'
  if (format !== 'plain_text' && format !== 'html') {
    return err('invalid_argument', 'input_format must be plain_text or html')
  }
  if (format === 'html') return writeHtml(payload.text)
  return writePlain(payload.text)
}

/**
 * @param {string} text
 */
async function writePlain(text) {
  const clipboard = currentClipboard()
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text)
      return ok(true)
    } catch (error) {
      if (legacyCopy(text)) return ok(true)
      return failure(error, 'copy')
    }
  }
  if (legacyCopy(text)) return ok(true)
  return unavailable()
}

/**
 * @param {string} html
 */
async function writeHtml(html) {
  const clipboard = currentClipboard()
  const ClipboardItemRef = globalThis.ClipboardItem
  if (!clipboard || typeof clipboard.write !== 'function' || typeof ClipboardItemRef !== 'function') {
    return unavailable()
  }
  try {
    const item = new ClipboardItemRef({
      'text/plain': new Blob([htmlToPlain(html)], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
    })
    await clipboard.write([item])
    return ok(true)
  } catch (error) {
    return failure(error, 'copy')
  }
}

/**
 * @param {string} payloadJson
 * @param {'text' | 'image'} kind
 */
async function hasType(payloadJson, kind) {
  const payload = parseObject(payloadJson)
  if (!payload) return err('invalid_argument', 'clipboard payload is not JSON')
  const clipboard = currentClipboard()
  if (!clipboard || typeof clipboard.read !== 'function') return unavailable()
  try {
    const items = await clipboard.read()
    const found = items.some((item) => {
      const types = item.types || []
      if (kind === 'image') return types.some((type) => type.startsWith('image/'))
      return types.includes('text/plain') || types.includes('text/html')
    })
    return ok(found)
  } catch (error) {
    return failure(error, 'paste')
  }
}

/**
 * @param {string} payloadJson
 */
async function getImage(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return err('invalid_argument', 'clipboard payload is not JSON')
  if (payload.format !== 'png' && payload.format !== 'jpeg') {
    return err('invalid_argument', 'image format must be png or jpeg')
  }
  const quality = qualityOf(payload)
  if (quality === null) return err('invalid_argument', 'jpeg_quality must be between 0 and 1')
  const clipboard = currentClipboard()
  if (!clipboard || typeof clipboard.read !== 'function') return unavailable()
  try {
    const wanted = payload.format === 'jpeg' ? 'image/jpeg' : 'image/png'
    const items = await clipboard.read()
    /** @type {{ bytes: Uint8Array, mime: string } | null} */
    let image = null
    for (const item of items) {
      const types = item.types || []
      const match = types.includes(wanted) ? wanted : types.find((type) => type.startsWith('image/'))
      if (!match || typeof item.getType !== 'function') continue
      const blob = await item.getType(match)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const sniffed = sniff(bytes)
      image = { bytes, mime: sniffed || normalizeMime(match) }
      break
    }
    if (!image) return ok(null)
    const output = await encodeImage(image.bytes, image.mime, wanted, quality)
    if (!output) return err('copy_failure', 'Failed to paste from clipboard: could not convert the image')
    const size = imageSize(output, wanted)
    if (!size) return err('copy_failure', 'Failed to paste from clipboard: image size is unreadable')
    return ok({ data: `data:${wanted};base64,${encodeBase64(output)}`, size })
  } catch (error) {
    return failure(error, 'paste')
  }
}

/**
 * @param {string} payloadJson
 */
async function setImage(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return err('invalid_argument', 'clipboard payload is not JSON')
  if (typeof payload.base64 !== 'string' || payload.base64.length === 0) {
    return err('invalid_argument', 'image base64 must not be empty')
  }
  const clipboard = currentClipboard()
  const ClipboardItemRef = globalThis.ClipboardItem
  if (!clipboard || typeof clipboard.write !== 'function' || typeof ClipboardItemRef !== 'function') {
    return unavailable()
  }
  let bytes
  try {
    bytes = decodeBase64(payload.base64)
  } catch {
    return err('copy_failure', 'Failed to copy to clipboard: image base64 is not valid')
  }
  const mime = sniff(bytes)
  if (!mime) return err('copy_failure', 'Failed to copy to clipboard: image is not a png or jpeg')
  try {
    const item = new ClipboardItemRef({
      [mime]: new Blob([bytes], { type: mime }),
    })
    await clipboard.write([item])
    return ok(null)
  } catch (error) {
    return failure(error, 'copy')
  }
}

/**
 * @param {string} payloadJson
 */
function setUrl(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return err('invalid_argument', 'clipboard payload is not JSON')
  if (typeof payload.url !== 'string' || !absoluteUrl(payload.url)) {
    return err('invalid_argument', 'url must be an absolute URL')
  }
  return err('unavailable', 'The browser clipboard has no URL type')
}

/**
 * @param {Uint8Array} bytes
 * @param {string} mime
 * @param {string} wanted
 * @param {number} quality
 * @returns {Promise<Uint8Array | null>}
 */
async function encodeImage(bytes, mime, wanted, quality) {
  const same = mime === wanted && (wanted !== 'image/jpeg' || quality === 1)
  if (same) return bytes
  if (typeof createImageBitmap !== 'function') return null
  const Canvas = typeof OffscreenCanvas === 'function' ? OffscreenCanvas : null
  if (!Canvas) return null
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }))
  try {
    const canvas = new Canvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(bitmap, 0, 0)
    const blob = await canvas.convertToBlob({ type: wanted, quality })
    return new Uint8Array(await blob.arrayBuffer())
  } finally {
    bitmap.close?.()
  }
}

/**
 * @param {string} text
 */
function legacyCopy(text) {
  if (typeof document === 'undefined' || !document) return false
  if (typeof document.createElement !== 'function' || typeof document.execCommand !== 'function') return false
  const area = document.createElement('textarea')
  area.value = text
  document.body?.appendChild?.(area)
  area.select?.()
  let copied = false
  try {
    copied = document.execCommand('copy') === true
  } catch {
    copied = false
  }
  document.body?.removeChild?.(area)
  return copied
}

function currentClipboard() {
  if (typeof navigator === 'undefined' || !navigator) return undefined
  return navigator.clipboard
}

/**
 * @param {unknown[]} items
 * @param {string} type
 */
async function textFromItems(items, type) {
  for (const item of items) {
    const types = item && item.types
    if (!types || !types.includes(type) || typeof item.getType !== 'function') continue
    const blob = await item.getType(type)
    return blob.text()
  }
  return null
}

/**
 * @param {string} html
 */
function htmlToPlain(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * @param {string} type
 */
function normalizeMime(type) {
  if (type === 'image/jpg' || type === 'image/jpeg') return 'image/jpeg'
  if (type === 'image/png') return 'image/png'
  return type
}

/**
 * @param {Uint8Array} bytes
 * @returns {string | null}
 */
function sniff(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  return null
}

/**
 * @param {Uint8Array} bytes
 * @param {string} mime
 * @returns {{ width: number, height: number } | null}
 */
function imageSize(bytes, mime) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (mime === 'image/png') {
    if (bytes.length < 24) return null
    return { width: view.getUint32(16), height: view.getUint32(20) }
  }
  if (mime === 'image/jpeg') {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null
      const marker = bytes[offset + 1]
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) }
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
        offset += 2
        continue
      }
      const length = view.getUint16(offset + 2)
      if (length < 2) return null
      offset += 2 + length
    }
  }
  return null
}

/**
 * @param {{ jpeg_quality?: unknown }} payload
 * @returns {number | null}
 */
function qualityOf(payload) {
  if (!Object.hasOwn(payload, 'jpeg_quality') || payload.jpeg_quality == null) return 1
  const value = payload.jpeg_quality
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return null
  return value
}

/**
 * @param {string} value
 */
function absoluteUrl(value) {
  const separator = value.indexOf('://')
  if (separator <= 0) return false
  const scheme = value.slice(0, separator)
  return /^[A-Za-z][A-Za-z0-9+.-]*$/.test(scheme) && value.length > separator + 3
}

/**
 * @param {string} value
 */
function decodeBase64(value) {
  const binary = globalThis.Buffer
    ? globalThis.Buffer.from(value, 'base64')
    : Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
  return new Uint8Array(binary.buffer, binary.byteOffset, binary.byteLength)
}

/**
 * @param {Uint8Array} bytes
 */
function encodeBase64(bytes) {
  if (globalThis.Buffer) return globalThis.Buffer.from(bytes).toString('base64')
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/**
 * @param {string} payloadJson
 * @returns {Record<string, unknown> | null}
 */
function parseObject(payloadJson) {
  if (!payloadJson || !payloadJson.trim()) return {}
  try {
    const value = JSON.parse(payloadJson)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    return value
  } catch {
    return null
  }
}

function unavailable() {
  return err('unavailable', 'The AsyncClipboard API is not available on this browser')
}

/**
 * @param {unknown} error
 * @param {'copy' | 'paste'} kind
 */
function failure(error, kind) {
  if (error && typeof error === 'object' && 'name' in error && error.name === 'NotAllowedError') {
    return err('permission_denied', 'User denied permission to access clipboard')
  }
  const cause = error && typeof error === 'object' && 'message' in error && error.message
    ? String(error.message)
    : 'unknown error'
  const action = kind === 'copy' ? 'copy to' : 'paste from'
  return err('copy_failure', `Failed to ${action} clipboard: ${cause}`)
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
