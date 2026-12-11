/**
 * Host plugin for `geeknative_screen_capture`. One function, same JSON envelope as a native module.
 * Browsers cannot block a screenshot or a screen recording, so protection calls report `not_available`.
 * Safe to call during server rendering.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function screenCapturePlugin(method, payloadJson) {
  switch (method) {
    case 'is_available':
      return ok(false)
    case 'prevent_screen_capture':
    case 'allow_screen_capture':
      return keyError(payloadJson) ?? unavailable('Screen capture cannot be blocked in a browser')
    case 'is_screen_capture_prevented':
    case 'is_screen_captured':
      return ok(false)
    case 'get_permission':
    case 'request_permission':
      return ok('granted')
    case 'enable_screenshot_detection':
      return unavailable('Screenshot detection is not available in a browser')
    case 'disable_screenshot_detection':
    case 'disable_app_switcher_protection':
      return ok(null)
    case 'take_screenshot_events':
      return ok({ count: 0 })
    case 'enable_app_switcher_protection':
      return blurError(payloadJson) ?? unavailable('App switcher protection is not available in a browser')
    default:
      return err('method_not_found', `Unknown screen capture method '${method}'`)
  }
}

/**
 * @param {string} payloadJson
 * @returns {string | null}
 */
function keyError(payloadJson) {
  const key = stringField(payloadJson, 'key')
  if (key === undefined) return err('invalid_payload', 'screen capture payload is not JSON')
  if (!key) return err('invalid_payload', 'screen capture key must not be empty')
  return null
}

/**
 * @param {string} payloadJson
 * @returns {string | null}
 */
function blurError(payloadJson) {
  /** @type {{ blur_intensity?: unknown }} */
  let payload = {}
  if (payloadJson) {
    try {
      payload = JSON.parse(payloadJson)
    } catch {
      return err('invalid_payload', 'screen capture payload is not JSON')
    }
  }
  const intensity = payload.blur_intensity === undefined ? 0.5 : payload.blur_intensity
  if (typeof intensity !== 'number' || !Number.isFinite(intensity) || intensity < 0 || intensity > 1) {
    return err('invalid_argument', 'blur intensity must be a number between 0 and 1')
  }
  return null
}

/**
 * @param {string} payloadJson
 * @param {string} key
 * @returns {string | undefined}
 */
function stringField(payloadJson, key) {
  if (!payloadJson) return ''
  try {
    const payload = JSON.parse(payloadJson)
    const value = payload[key]
    return typeof value === 'string' ? value : ''
  } catch {
    return undefined
  }
}

/** @param {string} message */
function unavailable(message) {
  return err('not_available', message)
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
