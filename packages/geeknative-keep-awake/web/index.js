const DEFAULT_TAG = 'geeknative-keep-awake'

/** Tags currently holding the screen awake. One Wake Lock covers the whole set. */
const tags = new Set()
/** @type {{ release?: () => Promise<void> | void } | null} */
let sentinel = null

/**
 * Host plugin for `geeknative_keep_awake`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no wake lock, so `is_available` is false.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function keepAwakePlugin(method, payloadJson) {
  switch (method) {
    case 'is_available':
      return ok(available())
    case 'activate':
      return activate(payloadJson)
    case 'deactivate':
      return deactivate(payloadJson)
    default:
      return err('method_not_found', `Unknown keep awake method '${method}'`)
  }
}

function available() {
  const wakeLock = currentWakeLock()
  return Boolean(wakeLock && typeof wakeLock.request === 'function')
}

/**
 * @param {string} payloadJson
 */
async function activate(payloadJson) {
  const tag = tagOf(payloadJson)
  if (!tag) return err('invalid_argument', 'keep awake tag must not be empty')
  const wakeLock = currentWakeLock()
  if (!wakeLock || typeof wakeLock.request !== 'function') {
    return err('keep_awake_unavailable', 'This browser cannot keep the screen awake')
  }
  if (!sentinel) {
    try {
      sentinel = await wakeLock.request('screen')
    } catch (error) {
      if (error && error.name === 'NotAllowedError') {
        return err('not_allowed', 'The browser refused the wake lock')
      }
      const message = error && error.message ? String(error.message) : 'Could not keep the screen awake'
      return err('keep_awake_unavailable', message)
    }
  }
  tags.add(tag)
  return ok(null)
}

/**
 * @param {string} payloadJson
 */
async function deactivate(payloadJson) {
  const tag = tagOf(payloadJson)
  if (!tag) return err('invalid_argument', 'keep awake tag must not be empty')
  if (!tags.has(tag)) return err('tag_not_active', `There is no active keep awake with tag '${tag}'`)
  tags.delete(tag)
  if (tags.size === 0 && sentinel) {
    const current = sentinel
    sentinel = null
    try {
      await current.release?.()
    } catch {
      // The lock is already gone. The tag set is what the next activate trusts.
    }
  }
  return ok(null)
}

function currentWakeLock() {
  if (typeof navigator === 'undefined') return undefined
  return navigator.wakeLock
}

/**
 * @param {string} payloadJson
 */
function tagOf(payloadJson) {
  let payload
  try {
    payload = JSON.parse(payloadJson)
  } catch {
    return null
  }
  if (!payload || typeof payload !== 'object' || !Object.hasOwn(payload, 'tag')) return DEFAULT_TAG
  return typeof payload.tag === 'string' && payload.tag ? payload.tag : null
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
