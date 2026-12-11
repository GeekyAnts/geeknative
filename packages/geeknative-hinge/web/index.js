/**
 * Host plugin for `geeknative_hinge`. One function, same JSON envelope as a native module.
 * The web platform has no hinge. `is_available` is false and `get_hinge` is null.
 * @param {string} method
 * @param {string} _payloadJson
 * @returns {Promise<string>}
 */
export async function hingePlugin(method, _payloadJson) {
  switch (method) {
    case 'is_available':
      return ok(false)
    case 'get_hinge':
      return ok(null)
    default:
      return err('method_not_found', `Unknown hinge method '${method}'`)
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
