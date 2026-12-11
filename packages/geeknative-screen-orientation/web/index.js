/** Last lock this page applied. The browser does not report the current lock. */
let lastLock = 'unknown'

const locks = {
  default: 'natural',
  all: 'any',
  portrait: 'portrait',
  portrait_up: 'portrait-primary',
  portrait_down: 'portrait-secondary',
  landscape: 'landscape',
  landscape_left: 'landscape-primary',
  landscape_right: 'landscape-secondary',
}

const types = {
  'portrait-primary': 'portrait_up',
  'portrait-secondary': 'portrait_down',
  'landscape-primary': 'landscape_left',
  'landscape-secondary': 'landscape_right',
}

/**
 * Host plugin for `geeknative_screen_orientation`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no screen, so reads return `unknown`.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function screenOrientationPlugin(method, payloadJson) {
  switch (method) {
    case 'get_orientation':
      return ok(readOrientation())
    case 'get_orientation_lock':
      return ok(lastLock)
    case 'lock':
      return applyLock(payloadJson)
    case 'unlock':
      return unlock()
    case 'supports_orientation_lock':
      return supports(payloadJson)
    default:
      return err('method_not_found', `Unknown screen orientation method '${method}'`)
  }
}

function readOrientation() {
  const orientation = currentScreen()?.orientation
  const type = orientation && typeof orientation.type === 'string' ? orientation.type : ''
  return types[type] || 'unknown'
}

/**
 * @param {string} payloadJson
 */
async function applyLock(payloadJson) {
  const policy = stringField(payloadJson, 'lock')
  if (!policy || !Object.hasOwn(locks, policy)) {
    return err('invalid_argument', 'orientation lock must be a known policy')
  }
  const orientation = currentScreen()?.orientation
  if (!orientation || typeof orientation.lock !== 'function') {
    return err('orientation_unavailable', 'This browser cannot lock screen orientation')
  }
  try {
    await orientation.lock(locks[policy])
  } catch (error) {
    if (error && error.name === 'NotAllowedError') {
      return err('not_allowed', 'The browser refused the orientation lock')
    }
    const message = error && error.message ? String(error.message) : 'Could not lock screen orientation'
    return err('orientation_unavailable', message)
  }
  lastLock = policy
  return ok(null)
}

async function unlock() {
  const orientation = currentScreen()?.orientation
  if (!orientation || typeof orientation.unlock !== 'function') {
    return err('orientation_unavailable', 'This browser cannot lock screen orientation')
  }
  try {
    orientation.unlock()
  } catch (error) {
    const message = error && error.message ? String(error.message) : 'Could not unlock screen orientation'
    return err('orientation_unavailable', message)
  }
  lastLock = 'default'
  return ok(null)
}

/**
 * @param {string} payloadJson
 */
function supports(payloadJson) {
  const policy = stringField(payloadJson, 'lock')
  if (!policy) return err('invalid_argument', 'orientation lock must be a known policy')
  if (policy === 'other' || policy === 'unknown') return ok(false)
  if (!Object.hasOwn(locks, policy)) return err('invalid_argument', 'orientation lock must be a known policy')
  return ok(true)
}

function currentScreen() {
  if (typeof screen === 'undefined') return undefined
  return screen
}

/**
 * @param {string} payloadJson
 * @param {string} key
 */
function stringField(payloadJson, key) {
  try {
    const value = JSON.parse(payloadJson)
    return value && typeof value[key] === 'string' && value[key] ? value[key] : null
  } catch {
    return null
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
