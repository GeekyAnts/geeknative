/**
 * Host plugin for `geeknative_brightness`. One function, same JSON envelope as a native module.
 * The web platform has no screen-brightness API.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function brightnessPlugin(method, payloadJson) {
  switch (method) {
    case 'request_permission':
    case 'get_permission':
      return ok('denied')
    case 'is_available':
      return ok(false)
    case 'get_brightness':
    case 'get_system_brightness':
    case 'get_system_brightness_mode':
    case 'is_using_system_brightness':
    case 'restore_system_brightness':
      return err('brightness_unavailable', 'Brightness is not available on web')
    case 'set_brightness':
    case 'set_system_brightness':
      return checked(payloadJson, 'brightness')
    case 'set_system_brightness_mode':
      return checkedMode(payloadJson)
    default:
      return err('method_not_found', `Unknown brightness method '${method}'`)
  }
}

/**
 * @param {string} payloadJson
 * @param {string} key
 */
function checked(payloadJson, key) {
  const value = numberField(payloadJson, key)
  if (value == null || value < 0 || value > 1) {
    return err('invalid_argument', 'brightness must be a number between 0 and 1')
  }
  return err('brightness_unavailable', 'Brightness is not available on web')
}

/** @param {string} payloadJson */
function checkedMode(payloadJson) {
  const mode = stringField(payloadJson, 'mode')
  if (mode !== 'automatic' && mode !== 'manual') {
    return err('invalid_argument', 'brightness mode must be automatic or manual')
  }
  return err('brightness_unavailable', 'Brightness is not available on web')
}

/**
 * @param {string} payloadJson
 * @param {string} key
 */
function numberField(payloadJson, key) {
  const payload = parse(payloadJson)
  if (!payload || typeof payload[key] !== 'number' || Number.isNaN(payload[key])) return null
  return payload[key]
}

/**
 * @param {string} payloadJson
 * @param {string} key
 */
function stringField(payloadJson, key) {
  const payload = parse(payloadJson)
  return payload && typeof payload[key] === 'string' ? payload[key] : null
}

/** @param {string} payloadJson */
function parse(payloadJson) {
  try {
    const value = JSON.parse(payloadJson)
    return value && typeof value === 'object' ? value : null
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
