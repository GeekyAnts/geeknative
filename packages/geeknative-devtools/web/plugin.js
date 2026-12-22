import { pause, reset, resume, snapshot } from './collector.js'

/**
 * Host plugin for `geeknative_devtools`. One function, same JSON envelope as a native module.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function devtoolsPlugin(method, payloadJson) {
  if (payloadJson) {
    try {
      JSON.parse(payloadJson)
    } catch {
      return err('invalid_payload', 'DevTools payload is not JSON')
    }
  }
  switch (method) {
    case 'snapshot':
      return ok(snapshot())
    case 'reset':
      reset()
      return ok(null)
    case 'pause':
      pause()
      return ok(null)
    case 'resume':
      resume()
      return ok(null)
    default:
      return err('method_not_found', `Unknown devtools method '${method}'`)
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
