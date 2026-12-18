/**
 * Host plugin for `geeknative_sms`. One function, same JSON envelope as a native module.
 * The browser has no SMS composer, matching Expo SMS on web.
 * @param {string} method
 * @param {string} _payloadJson
 * @returns {Promise<string>}
 */
export async function smsPlugin(method, _payloadJson) {
  switch (method) {
    case 'is_available':
      return JSON.stringify({ ok: true, data: false })
    case 'send_sms':
      return JSON.stringify({
        ok: false,
        code: 'unavailable',
        message: 'SMS is not available',
      })
    default:
      return JSON.stringify({
        ok: false,
        code: 'method_not_found',
        message: `Unknown sms method '${method}'`,
      })
  }
}
