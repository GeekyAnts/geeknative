/**
 * Host plugin for `geeknative_secure_store`. One function, same JSON envelope as a native module.
 * The browser stores values in localStorage. There is no keychain, so the service, accessibility,
 * access group, and authentication options are ignored. Server rendering has no localStorage.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function secureStorePlugin(method, payloadJson) {
  /** @type {Record<string, unknown>} */
  let payload = {}
  if (payloadJson) {
    try {
      const parsed = JSON.parse(payloadJson)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return err('invalid_argument', 'Payload is not a JSON object')
      }
      payload = parsed
    } catch {
      return err('invalid_argument', 'Payload is not JSON')
    }
  }

  if (method === 'is_available') return ok(storage() !== null)
  if (method === 'can_use_biometric_authentication') return ok(false)

  if (method !== 'set_item' && method !== 'get_item' && method !== 'delete_item') {
    return err('method_not_found', `Unknown secure_store method '${method}'`)
  }

  const store = storage()
  if (!store) return err('secure_store_unavailable', 'Secure store is not available')
  const key = payload.key
  if (typeof key !== 'string' || key.length === 0) {
    return err('invalid_argument', 'Key must be a non-empty string')
  }

  if (method === 'set_item') {
    if (typeof payload.value !== 'string') return err('invalid_argument', 'Value must be a string')
    store.setItem(key, payload.value)
    return ok(null)
  }
  if (method === 'get_item') return ok(store.getItem(key))
  store.removeItem(key)
  return ok(null)
}

/** @returns {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null} */
function storage() {
  try {
    const candidate = globalThis.localStorage
    if (
      !candidate
      || typeof candidate.getItem !== 'function'
      || typeof candidate.setItem !== 'function'
      || typeof candidate.removeItem !== 'function'
    ) {
      return null
    }
    return candidate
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
