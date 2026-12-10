/**
 * Host plugin for `geeknative_haptic`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no navigator, so the call succeeds without a pulse.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function hapticPlugin(method, payloadJson) {
  const pattern = patternFor(method, payloadJson)
  if (typeof pattern === 'string') return pattern
  const vibrate = typeof navigator !== 'undefined' ? navigator.vibrate : undefined
  if (typeof vibrate === 'function') vibrate(pattern)
  return ok(null)
}

/**
 * @param {string} method
 * @param {string} payloadJson
 * @returns {number | number[] | string}
 */
function patternFor(method, payloadJson) {
  /** @type {{ style?: string, kind?: string }} */
  let payload = {}
  if (payloadJson) {
    try {
      payload = JSON.parse(payloadJson)
    } catch {
      return err('invalid_payload', 'Haptic payload is not JSON')
    }
  }
  switch (method) {
    case 'impact':
      if (payload.style === 'light') return 10
      if (payload.style === 'medium') return 20
      if (payload.style === 'heavy') return 40
      return err('invalid_payload', 'impact style must be light, medium, or heavy')
    case 'notification':
      if (payload.kind === 'success') return [10, 40, 20]
      if (payload.kind === 'warning') return [30]
      if (payload.kind === 'error') return [40, 30, 40]
      return err('invalid_payload', 'notification kind must be success, warning, or error')
    case 'selection':
      return 10
    default:
      return err('method_not_found', `Unknown haptic method '${method}'`)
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
