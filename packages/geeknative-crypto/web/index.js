/**
 * Host plugin for `geeknative_crypto`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no Web Crypto API, so those calls return an error envelope.
 * MD2, MD4, MD5, and AES-192 are unavailable in the browser.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function cryptoPlugin(method, payloadJson) {
  switch (method) {
    case 'digest':
      return digest(payloadJson, false)
    case 'digest_string':
      return digest(payloadJson, true)
    case 'get_random_bytes':
      return randomBytes(payloadJson)
    case 'get_random_bytes_async':
      return randomBytes(payloadJson)
    case 'get_random_values':
      return randomValues(payloadJson)
    case 'random_uuid':
      return randomUuid()
    case 'generate_key':
      return generateKey(payloadJson)
    case 'import_key':
      return importKey(payloadJson)
    case 'key_bytes':
      return keyBytes(payloadJson)
    case 'key_encoded':
      return keyEncoded(payloadJson)
    case 'aes_encrypt':
      return aesEncrypt(payloadJson)
    case 'aes_decrypt':
      return aesDecrypt(payloadJson)
    case 'sealed_from_combined':
      return sealedFromCombined(payloadJson)
    case 'sealed_from_parts':
      return sealedFromParts(payloadJson)
    case 'sealed_ciphertext':
      return sealedCiphertext(payloadJson)
    case 'sealed_combined':
      return sealedEncode(payloadJson, 'combined')
    case 'sealed_iv':
      return sealedEncode(payloadJson, 'iv')
    case 'sealed_tag':
      return sealedEncode(payloadJson, 'tag')
    default:
      return err('method_not_found', `Unknown crypto method '${method}'`)
  }
}

const HASHES = {
  sha1: 'SHA-1',
  sha256: 'SHA-256',
  sha384: 'SHA-384',
  sha512: 'SHA-512',
}

const TAG_LENGTHS = [4, 8, 12, 13, 14, 15, 16]

const KINDS = {
  int8: 1,
  uint8: 1,
  uint8_clamped: 1,
  int16: 2,
  uint16: 2,
  int32: 4,
  uint32: 4,
}

/**
 * @param {string} payloadJson
 * @param {boolean} asString
 */
async function digest(payloadJson, asString) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const algorithm = payload.algorithm
  if (algorithm === 'md2' || algorithm === 'md4' || algorithm === 'md5') {
    return err('unavailable', `${algorithm} is not available on this platform`)
  }
  if (typeof algorithm !== 'string' || !HASHES[algorithm]) {
    return err('invalid_argument', 'algorithm must be sha1, sha256, sha384, sha512, md5, md2, or md4')
  }
  const subtle = currentSubtle()
  if (!subtle) return unavailable()
  /** @type {Uint8Array | null} */
  let bytes
  /** @type {string} */
  let encoding = 'hex'
  if (asString) {
    if (typeof payload.data !== 'string') return err('invalid_argument', 'data must be a string')
    encoding = payload.encoding ?? 'hex'
    if (encoding !== 'hex' && encoding !== 'base64') {
      return err('invalid_argument', 'encoding must be hex or base64')
    }
    bytes = utf8(payload.data)
    if (!bytes) return unavailable()
  } else {
    bytes = readBinary(payload.data)
    if (!bytes) return err('invalid_argument', 'data must be bytes or base64')
  }
  try {
    const hash = new Uint8Array(await subtle.digest(HASHES[algorithm], bytes))
    return ok(asString ? (encoding === 'base64' ? encodeBase64(hash) : toHex(hash)) : Array.from(hash))
  } catch (error) {
    if (isSecureContextError(error)) return unavailable()
    return err('invalid_argument', errorMessage(error, 'digest failed'))
  }
}

/**
 * @param {string} payloadJson
 */
function randomBytes(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const count = flooredCount(payload.byte_count)
  if (count === null) return err('invalid_argument', 'byte_count must be a number from 0 to 1024')
  const crypto = currentCrypto()
  if (!crypto || typeof crypto.getRandomValues !== 'function') return unavailable()
  try {
    const bytes = new Uint8Array(count)
    if (count > 0) crypto.getRandomValues(bytes)
    return ok(Array.from(bytes))
  } catch (error) {
    return err('unavailable', errorMessage(error, 'The Web Crypto API is not available'))
  }
}

/**
 * @param {string} payloadJson
 */
function randomValues(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const kind = payload.kind
  const width = typeof kind === 'string' ? KINDS[kind] : undefined
  if (!width) return err('invalid_argument', 'kind must be an integer typed array')
  if (typeof payload.length !== 'number' || !Number.isFinite(payload.length) || payload.length < 0) {
    return err('invalid_argument', 'length must be a non-negative integer')
  }
  const length = Math.floor(payload.length)
  if (length * width > 65536) return err('invalid_argument', 'length exceeds 65536 bytes')
  const crypto = currentCrypto()
  if (!crypto || typeof crypto.getRandomValues !== 'function') return unavailable()
  try {
    const array = typedArray(kind, length)
    if (length > 0) crypto.getRandomValues(array)
    return ok({ kind, values: Array.from(array) })
  } catch (error) {
    return err('invalid_argument', errorMessage(error, 'getRandomValues failed'))
  }
}

function randomUuid() {
  const crypto = currentCrypto()
  if (!crypto || typeof crypto.randomUUID !== 'function') return unavailable()
  try {
    return ok(crypto.randomUUID())
  } catch (error) {
    if (isSecureContextError(error)) return unavailable()
    return err('unavailable', errorMessage(error, 'The Web Crypto API is not available'))
  }
}

/**
 * @param {string} payloadJson
 */
async function generateKey(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const size = payload.size ?? 256
  if (size !== 128 && size !== 192 && size !== 256) {
    return err('invalid_argument', 'size must be 128, 192, or 256')
  }
  if (size === 192) return err('unavailable', 'AES-192 is not available on this platform')
  const subtle = currentSubtle()
  if (!subtle) return unavailable()
  try {
    const key = await subtle.generateKey({ name: 'AES-GCM', length: size }, true, ['encrypt', 'decrypt'])
    const bytes = new Uint8Array(await subtle.exportKey('raw', key))
    return ok({ size, bytes: Array.from(bytes) })
  } catch (error) {
    if (isSecureContextError(error)) return unavailable()
    return err('unavailable', errorMessage(error, 'AES key generation failed'))
  }
}

/**
 * @param {string} payloadJson
 */
async function importKey(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const bytes = keyMaterial(payload)
  if (!bytes) return err('invalid_argument', 'key must be 16, 24, or 32 bytes')
  if (bytes.length === 24) return err('unavailable', 'AES-192 is not available on this platform')
  const subtle = currentSubtle()
  if (!subtle) return unavailable()
  try {
    await subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
    return ok({ size: bytes.length * 8, bytes: Array.from(bytes) })
  } catch (error) {
    if (isSecureContextError(error)) return unavailable()
    return err('invalid_argument', errorMessage(error, 'key import failed'))
  }
}

/**
 * @param {string} payloadJson
 */
function keyBytes(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const key = readKey(payload.key)
  if (!key) return err('invalid_argument', 'key bytes must match size')
  return ok(Array.from(key))
}

/**
 * @param {string} payloadJson
 */
function keyEncoded(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const key = readKey(payload.key)
  if (!key) return err('invalid_argument', 'key bytes must match size')
  if (payload.encoding !== 'hex' && payload.encoding !== 'base64') {
    return err('invalid_argument', 'encoding must be hex or base64')
  }
  return ok(payload.encoding === 'base64' ? encodeBase64(key) : toHex(key))
}

/**
 * @param {string} payloadJson
 */
async function aesEncrypt(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const subtle = currentSubtle()
  const crypto = currentCrypto()
  if (!subtle || !crypto || typeof crypto.getRandomValues !== 'function') return unavailable()
  const keyBytes = readKey(payload.key)
  if (!keyBytes) return err('invalid_argument', 'key must be 16, 24, or 32 bytes')
  if (keyBytes.length === 24) return err('unavailable', 'AES-192 is not available on this platform')
  const tagLength = payload.tag_length ?? 16
  if (!TAG_LENGTHS.includes(tagLength)) {
    return err('invalid_argument', 'tag_length must be 4, 8, 12, 13, 14, 15, or 16')
  }
  const plaintext = readBinary(payload.plaintext)
  if (!plaintext) return err('invalid_argument', 'plaintext must be bytes or base64')
  const iv = nonceBytes(payload.nonce, crypto)
  if (typeof iv === 'string') return iv
  const extra = optionalBinary(payload.additional_data, 'additional_data')
  if (typeof extra === 'string') return extra
  try {
    const key = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt'])
    /** @type {AesGcmParams} */
    const params = { name: 'AES-GCM', iv, tagLength: tagLength * 8 }
    if (extra) params.additionalData = extra
    const out = new Uint8Array(await subtle.encrypt(params, key, plaintext))
    if (out.length < tagLength) return err('encryption_failed', 'AES-GCM encryption failed')
    return ok(sealed(
      iv,
      out.slice(0, out.length - tagLength),
      out.slice(out.length - tagLength),
    ))
  } catch (error) {
    if (isSecureContextError(error)) return unavailable()
    return err('encryption_failed', errorMessage(error, 'AES-GCM encryption failed'))
  }
}

/**
 * @param {string} payloadJson
 */
async function aesDecrypt(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const subtle = currentSubtle()
  if (!subtle) return unavailable()
  const keyBytes = readKey(payload.key)
  if (!keyBytes) return err('invalid_argument', 'key must be 16, 24, or 32 bytes')
  if (keyBytes.length === 24) return err('unavailable', 'AES-192 is not available on this platform')
  const sealedData = readSealed(payload.sealed)
  if (!sealedData) return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  const output = payload.output ?? 'bytes'
  if (output !== 'bytes' && output !== 'base64') {
    return err('invalid_argument', 'output must be bytes or base64')
  }
  const extra = optionalBinary(payload.additional_data, 'additional_data')
  if (typeof extra === 'string') return extra
  try {
    const key = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt'])
    const combined = new Uint8Array(sealedData.ciphertext.length + sealedData.tag.length)
    combined.set(sealedData.ciphertext, 0)
    combined.set(sealedData.tag, sealedData.ciphertext.length)
    /** @type {AesGcmParams} */
    const params = {
      name: 'AES-GCM',
      iv: sealedData.iv,
      tagLength: sealedData.tag.length * 8,
    }
    if (extra) params.additionalData = extra
    const plain = new Uint8Array(await subtle.decrypt(params, key, combined))
    return ok(output === 'base64' ? encodeBase64(plain) : Array.from(plain))
  } catch (error) {
    if (isSecureContextError(error)) return unavailable()
    return err('decryption_failed', errorMessage(error, 'AES-GCM authentication failed'))
  }
}

/**
 * @param {string} payloadJson
 */
function sealedFromCombined(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const combined = readBinary(payload.combined)
  if (!combined) return err('invalid_argument', 'combined must be bytes or base64')
  const ivLength = payload.iv_length ?? 12
  const tagLength = payload.tag_length ?? 16
  if (!Number.isInteger(ivLength) || !Number.isInteger(tagLength) || ivLength < 1 || tagLength < 1) {
    return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  }
  if (!TAG_LENGTHS.includes(tagLength) || ivLength + tagLength > combined.length) {
    return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  }
  return ok(sealed(
    combined.slice(0, ivLength),
    combined.slice(ivLength, combined.length - tagLength),
    combined.slice(combined.length - tagLength),
  ))
}

/**
 * @param {string} payloadJson
 */
function sealedFromParts(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const iv = readBinary(payload.iv)
  if (!iv || iv.length < 1) return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  if (payload.ciphertext_with_tag !== undefined) {
    const body = readBinary(payload.ciphertext_with_tag)
    const tagLength = payload.tag_length ?? 16
    if (!body || !TAG_LENGTHS.includes(tagLength) || body.length < tagLength) {
      return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
    }
    return ok(sealed(iv, body.slice(0, body.length - tagLength), body.slice(body.length - tagLength)))
  }
  const ciphertext = readBinary(payload.ciphertext)
  const tag = readBinary(payload.tag)
  if (!ciphertext || !tag || !TAG_LENGTHS.includes(tag.length)) {
    return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  }
  return ok(sealed(iv, ciphertext, tag))
}

/**
 * @param {string} payloadJson
 */
function sealedCiphertext(payloadJson) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const sealedData = readSealed(payload.sealed)
  if (!sealedData) return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  const encoding = payload.encoding ?? 'bytes'
  if (encoding !== 'bytes' && encoding !== 'base64') {
    return err('invalid_argument', 'encoding must be bytes or base64')
  }
  const bytes = payload.include_tag ? concat(sealedData.ciphertext, sealedData.tag) : sealedData.ciphertext
  return ok(encoding === 'base64' ? encodeBase64(bytes) : Array.from(bytes))
}

/**
 * @param {string} payloadJson
 * @param {'combined' | 'iv' | 'tag'} part
 */
function sealedEncode(payloadJson, part) {
  const payload = parseObject(payloadJson)
  if (!payload) return badPayload()
  const sealedData = readSealed(payload.sealed)
  if (!sealedData) return err('invalid_sealed_data', 'sealed data is shorter than the iv and the tag')
  const encoding = payload.encoding ?? 'bytes'
  if (encoding !== 'bytes' && encoding !== 'base64') {
    return err('invalid_argument', 'encoding must be bytes or base64')
  }
  const bytes = part === 'iv'
    ? sealedData.iv
    : part === 'tag'
      ? sealedData.tag
      : concat(sealedData.iv, sealedData.ciphertext, sealedData.tag)
  return ok(encoding === 'base64' ? encodeBase64(bytes) : Array.from(bytes))
}

/**
 * @param {unknown} nonce
 * @param {Crypto} crypto
 * @returns {Uint8Array | string}
 */
function nonceBytes(nonce, crypto) {
  if (nonce == null) return crypto.getRandomValues(new Uint8Array(12))
  if (typeof nonce !== 'object' || Array.isArray(nonce)) {
    return err('invalid_argument', 'nonce must be a length or bytes')
  }
  if ('length' in nonce) {
    const length = /** @type {{ length?: unknown }} */ (nonce).length
    if (typeof length !== 'number' || !Number.isFinite(length) || Math.floor(length) < 1) {
      return err('nonce_generation_failed', 'nonce length must be positive')
    }
    return crypto.getRandomValues(new Uint8Array(Math.floor(length)))
  }
  if ('bytes' in nonce) {
    const bytes = readBinary(/** @type {{ bytes?: unknown }} */ (nonce).bytes)
    if (!bytes || bytes.length < 1) return err('nonce_generation_failed', 'nonce bytes are empty')
    return bytes
  }
  return err('invalid_argument', 'nonce must be a length or bytes')
}

/**
 * @param {unknown} value
 * @param {string} name
 * @returns {Uint8Array | null | string}
 */
function optionalBinary(value, name) {
  if (value == null) return null
  const bytes = readBinary(value)
  if (!bytes) return err('invalid_argument', `${name} must be bytes or base64`)
  return bytes
}

/**
 * @param {unknown} value
 * @returns {Uint8Array | null}
 */
function keyMaterial(value) {
  if (!value || typeof value !== 'object') return null
  const record = /** @type {Record<string, unknown>} */ (value)
  if (record.bytes !== undefined) return readKeyBytes(readBinary(record.bytes))
  if (typeof record.encoded !== 'string') return null
  if (record.encoding === 'hex') return readKeyBytes(decodeHex(record.encoded))
  if (record.encoding === 'base64') return readKeyBytes(decodeBase64(record.encoded))
  return null
}

/**
 * @param {Uint8Array | null} bytes
 */
function readKeyBytes(bytes) {
  if (!bytes || (bytes.length !== 16 && bytes.length !== 24 && bytes.length !== 32)) return null
  return bytes
}

/**
 * @param {unknown} key
 * @returns {Uint8Array | null}
 */
function readKey(key) {
  if (!key || typeof key !== 'object') return null
  const record = /** @type {{ size?: unknown, bytes?: unknown }} */ (key)
  const bytes = readBinary(record.bytes)
  if (!bytes || (bytes.length !== 16 && bytes.length !== 24 && bytes.length !== 32)) return null
  if (record.size != null && record.size !== bytes.length * 8) return null
  return bytes
}

/**
 * @param {unknown} value
 * @returns {{ iv: Uint8Array, ciphertext: Uint8Array, tag: Uint8Array } | null}
 */
function readSealed(value) {
  if (!value || typeof value !== 'object') return null
  const record = /** @type {{ iv?: unknown, ciphertext?: unknown, tag?: unknown }} */ (value)
  const iv = readBinary(record.iv)
  const ciphertext = readBinary(record.ciphertext)
  const tag = readBinary(record.tag)
  if (!iv || !ciphertext || !tag || iv.length < 1 || !TAG_LENGTHS.includes(tag.length)) return null
  return { iv, ciphertext, tag }
}

/**
 * @param {Uint8Array} iv
 * @param {Uint8Array} ciphertext
 * @param {Uint8Array} tag
 */
function sealed(iv, ciphertext, tag) {
  return {
    iv: Array.from(iv),
    ciphertext: Array.from(ciphertext),
    tag: Array.from(tag),
    iv_size: iv.length,
    tag_size: tag.length,
    combined_size: iv.length + ciphertext.length + tag.length,
  }
}

/**
 * @param {string} kind
 * @param {number} length
 */
function typedArray(kind, length) {
  if (kind === 'int8') return new Int8Array(length)
  if (kind === 'uint8') return new Uint8Array(length)
  if (kind === 'uint8_clamped') return new Uint8ClampedArray(length)
  if (kind === 'int16') return new Int16Array(length)
  if (kind === 'uint16') return new Uint16Array(length)
  if (kind === 'int32') return new Int32Array(length)
  return new Uint32Array(length)
}

/**
 * @param {string} text
 * @returns {Uint8Array | null}
 */
function utf8(text) {
  try {
    if (typeof TextEncoder !== 'function') return null
    return new TextEncoder().encode(text)
  } catch {
    return null
  }
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function flooredCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const count = Math.floor(value)
  if (count < 0 || count > 1024) return null
  return count
}

/**
 * @param {unknown} value
 * @returns {Uint8Array | null}
 */
function readBinary(value) {
  if (Array.isArray(value)) {
    const out = new Uint8Array(value.length)
    for (let index = 0; index < value.length; index += 1) {
      const byte = value[index]
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) return null
      out[index] = byte
    }
    return out
  }
  if (typeof value === 'string') return decodeBase64(value)
  return null
}

/**
 * @param {Uint8Array[]} parts
 */
function concat(...parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/**
 * @param {Uint8Array} bytes
 */
function toHex(bytes) {
  let out = ''
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0')
  return out
}

/**
 * @param {string} text
 * @returns {Uint8Array | null}
 */
function decodeHex(text) {
  if (text.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(text)) return null
  const out = new Uint8Array(text.length / 2)
  for (let index = 0; index < out.length; index += 1) {
    out[index] = Number.parseInt(text.slice(index * 2, index * 2 + 2), 16)
  }
  return out
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/**
 * @param {Uint8Array} bytes
 */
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

/**
 * @param {string} text
 * @returns {Uint8Array | null}
 */
function decodeBase64(text) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || (text.includes('=') && text.length % 4 !== 0)) return null
  const trimmed = text.replace(/=+$/, '')
  if (trimmed.length % 4 === 1) return null
  const out = []
  for (let index = 0; index < trimmed.length; index += 4) {
    const chunk = trimmed.slice(index, index + 4)
    const values = [...chunk].map((char) => ALPHABET.indexOf(char))
    if (values.some((value) => value < 0)) return null
    out.push((values[0] << 2) | (values[1] >> 4))
    if (chunk.length > 2) out.push(((values[1] & 15) << 4) | (values[2] >> 2))
    if (chunk.length > 3) out.push(((values[2] & 3) << 6) | values[3])
  }
  return Uint8Array.from(out)
}

function currentCrypto() {
  try {
    const value = globalThis.crypto
    if (!value || typeof value !== 'object') return null
    return value
  } catch {
    return null
  }
}

function currentSubtle() {
  const crypto = currentCrypto()
  if (!crypto || !crypto.subtle || typeof crypto.subtle.digest !== 'function') return null
  return crypto.subtle
}

/**
 * @param {unknown} error
 */
function isSecureContextError(error) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return /secure|insecure/i.test(message)
}

/**
 * @param {unknown} error
 * @param {string} fallback
 */
function errorMessage(error, fallback) {
  if (error && typeof error === 'object' && 'message' in error && error.message) return String(error.message)
  return fallback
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

function badPayload() {
  return err('invalid_argument', 'crypto payload is not JSON')
}

function unavailable() {
  return err('unavailable', 'The Web Crypto API is not available')
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
