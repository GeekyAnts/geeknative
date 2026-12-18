/**
 * Host plugin for `geeknative_sharing`. One function, same JSON envelope as a native module.
 * Web uses the Web Share API. A local file URL cannot be shared here.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function sharingPlugin(method, payloadJson) {
  switch (method) {
    case 'is_available':
      return ok(canShare())
    case 'share':
      return share(payloadJson)
    default:
      return fail('method_not_found', `Unknown sharing method '${method}'`)
  }
}

function canShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
}

/**
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
async function share(payloadJson) {
  let payload
  try {
    payload = JSON.parse(payloadJson)
  } catch {
    return fail('invalid_payload', 'share payload is not JSON')
  }
  const url = payload && payload.url
  if (typeof url !== 'string' || url.length === 0) {
    return fail('invalid_payload', 'share needs a url')
  }
  if (!canShare()) {
    return fail('unavailable', 'Sharing is not available')
  }
  if (url.startsWith('file:')) {
    return fail('unavailable', 'Local files cannot be shared on web')
  }
  const data = { url }
  if (typeof payload.dialog_title === 'string') data.title = payload.dialog_title
  try {
    await navigator.share(data)
    return ok(null)
  } catch (error) {
    const name = error && error.name
    if (name === 'AbortError') return fail('cancelled', 'The share sheet was dismissed')
    if (name === 'NotAllowedError') return fail('not_allowed', 'Sharing is not allowed')
    const message = error && error.message ? error.message : 'Sharing is not available'
    return fail('unavailable', message)
  }
}

function ok(data) {
  return JSON.stringify({ ok: true, data })
}

function fail(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
