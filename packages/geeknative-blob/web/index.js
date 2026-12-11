/** @type {Map<string, { bytes: Uint8Array, mimeType: string }>} */
const blobs = new Map()
let nextId = 1

/**
 * Host plugin for `geeknative_blob`. One function, same JSON envelope as a native module.
 * Bytes stay in this process. Line endings and slice indexes follow expo-blob.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function blobPlugin(method, payloadJson) {
  if (method !== 'create' && method !== 'slice' && method !== 'text' && method !== 'bytes' && method !== 'release') {
    return err('method_not_found', `Unknown blob method '${method}'`)
  }
  /** @type {Record<string, unknown>} */
  let payload
  try {
    const parsed = JSON.parse(payloadJson)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return err('invalid_payload', 'Blob payload is not JSON')
    }
    payload = parsed
  } catch {
    return err('invalid_payload', 'Blob payload is not JSON')
  }
  if (method === 'create') return create(payload)
  const id = payload.id
  if (typeof id !== 'string') return err('type_error', 'Blob id must be a string')
  const entry = blobs.get(id)
  if (!entry) return err('not_found', `Unknown blob '${id}'`)
  if (method === 'release') {
    blobs.delete(id)
    return ok(null)
  }
  if (method === 'text') return ok(new TextDecoder('utf-8', { fatal: false }).decode(entry.bytes))
  if (method === 'bytes') return ok(encodeBase64(entry.bytes))
  return slice(entry.bytes, payload)
}

/** @param {Record<string, unknown>} payload */
function create(payload) {
  if (payload.parts === null || (payload.parts !== undefined && !Array.isArray(payload.parts))) {
    return err('type_error', 'Blob parts must be an array')
  }
  const endings = payload.endings === undefined || payload.endings === null ? 'transparent' : payload.endings
  if (endings !== 'transparent' && endings !== 'native') {
    return err(
      'type_error',
      `Provided '${String(endings)}' endings value is not a valid enum value of EndingType, try 'native' or 'transparent'`,
    )
  }
  const rawType = payload.type === undefined || payload.type === null ? '' : payload.type
  if (typeof rawType !== 'string') return err('type_error', 'Blob type must be a string')
  /** @type {Uint8Array[]} */
  const chunks = []
  for (const part of /** @type {unknown[]} */ (payload.parts ?? [])) {
    const built = partBytes(part, endings === 'native')
    if (typeof built === 'string') return built
    chunks.push(built)
  }
  return store(concat(chunks), normalizeType(rawType))
}

/**
 * @param {unknown} part
 * @param {boolean} native
 * @returns {Uint8Array | string}
 */
function partBytes(part, native) {
  if (!part || typeof part !== 'object' || Array.isArray(part)) {
    return err('type_error', 'Blob part must be text, base64, or a blob id')
  }
  const record = /** @type {Record<string, unknown>} */ (part)
  const kinds = ['text', 'base64', 'blob'].filter((key) => record[key] !== undefined && record[key] !== null)
  if (kinds.length !== 1) return err('type_error', 'Blob part must be text, base64, or a blob id')
  if (kinds[0] === 'text') {
    if (typeof record.text !== 'string') return err('type_error', 'Blob part must be text, base64, or a blob id')
    const text = native ? toNativeNewlines(record.text) : record.text
    return new TextEncoder().encode(text)
  }
  if (kinds[0] === 'base64') {
    if (typeof record.base64 !== 'string') return err('type_error', 'Blob part must be text, base64, or a blob id')
    const decoded = decodeBase64(record.base64)
    if (!decoded) return err('invalid_argument', 'Blob part base64 is invalid')
    return decoded
  }
  if (typeof record.blob !== 'string') return err('type_error', 'Blob part must be text, base64, or a blob id')
  const nested = blobs.get(record.blob)
  if (!nested) return err('not_found', `Unknown blob '${record.blob}'`)
  return nested.bytes
}

/**
 * @param {Uint8Array} bytes
 * @param {Record<string, unknown>} payload
 */
function slice(bytes, payload) {
  const start = optionalIndex(payload, 'start')
  if (typeof start === 'string') return start
  const end = optionalIndex(payload, 'end')
  if (typeof end === 'string') return end
  const rawType = payload.type === undefined || payload.type === null ? '' : payload.type
  if (typeof rawType !== 'string') return err('type_error', 'Blob type must be a string')
  const size = bytes.length
  const from = clampIndex(start, size, 0)
  const to = clampIndex(end, size, size)
  const sliced = to <= from ? new Uint8Array() : bytes.slice(from, to)
  return store(sliced, normalizeType(rawType))
}

/**
 * @param {Record<string, unknown>} payload
 * @param {string} key
 * @returns {number | null | string}
 */
function optionalIndex(payload, key) {
  if (!(key in payload) || payload[key] === null) return null
  const value = payload[key]
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return err('type_error', `Blob slice ${key} must be an integer`)
  }
  return value
}

/**
 * @param {number | null} value
 * @param {number} size
 * @param {number} fallback
 */
function clampIndex(value, size, fallback) {
  if (value === null) return fallback
  if (value < 0) return Math.max(size + value, 0)
  return Math.min(value, size)
}

/** @param {string} type */
function normalizeType(type) {
  let out = ''
  for (let index = 0; index < type.length; index++) {
    const code = type.charCodeAt(index)
    if (code < 0x20 || code > 0x7e) return ''
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : type[index]
  }
  return out
}

/** @param {string} text */
function toNativeNewlines(text) {
  let out = ''
  let prevCr = false
  for (const char of text) {
    if (char === '\r') {
      out += '\n'
      prevCr = true
      continue
    }
    if (!prevCr || char !== '\n') out += char
    prevCr = false
  }
  return out
}

/** @param {Uint8Array} bytes @param {string} mimeType */
function store(bytes, mimeType) {
  const id = String(nextId++)
  blobs.set(id, { bytes, mimeType })
  return ok({ id, size: bytes.length, mime_type: mimeType })
}

/** @param {Uint8Array[]} chunks */
function concat(chunks) {
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** @param {Uint8Array} bytes */
function encodeBase64(bytes) {
  let out = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]
    const b = index + 1 < bytes.length ? bytes[index + 1] : 0
    const c = index + 2 < bytes.length ? bytes[index + 2] : 0
    const triple = (a << 16) | (b << 8) | c
    out += ALPHABET[(triple >> 18) & 63]
    out += ALPHABET[(triple >> 12) & 63]
    out += index + 1 < bytes.length ? ALPHABET[(triple >> 6) & 63] : '='
    out += index + 2 < bytes.length ? ALPHABET[triple & 63] : '='
  }
  return out
}

/** @param {string} text @returns {Uint8Array | null} */
function decodeBase64(text) {
  if (text.length % 4 !== 0) return null
  let padding = 0
  for (let index = text.length - 1; index >= 0 && text[index] === '='; index--) padding++
  if (padding > 2 || (text.match(/=/g) || []).length !== padding) return null
  /** @type {number[]} */
  const out = []
  for (let index = 0; index < text.length; index += 4) {
    const codes = [
      text.charCodeAt(index),
      text.charCodeAt(index + 1),
      text.charCodeAt(index + 2),
      text.charCodeAt(index + 3),
    ]
    if (codes[0] === 61 || codes[1] === 61 || (codes[2] === 61 && codes[3] !== 61)) return null
    if (index + 4 < text.length && (codes[2] === 61 || codes[3] === 61)) return null
    const values = codes.map((code) => (code === 61 ? 0 : alphabetValue(code)))
    if (values.some((value) => value < 0)) return null
    out.push(((values[0] << 2) | (values[1] >> 4)) & 255)
    if (codes[2] !== 61) out.push(((values[1] << 4) | (values[2] >> 2)) & 255)
    if (codes[3] !== 61) out.push(((values[2] << 6) | values[3]) & 255)
  }
  return Uint8Array.from(out)
}

/** @param {number} code */
function alphabetValue(code) {
  if (code >= 65 && code <= 90) return code - 65
  if (code >= 97 && code <= 122) return code - 97 + 26
  if (code >= 48 && code <= 57) return code - 48 + 52
  if (code === 43) return 62
  if (code === 47) return 63
  return -1
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
