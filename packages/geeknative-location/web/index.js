let lastFix = { current: null }

/**
 * Host plugin for `geeknative_location`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no navigator, so it returns an error envelope.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function locationPlugin(method, payloadJson) {
  const geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : undefined
  switch (method) {
    case 'request_permission':
    case 'get_permission':
      return ok(await permission(geolocation))
    case 'get_current_location':
      return current(geolocation, payloadJson)
    case 'get_last_known_location':
      return ok(lastFix.current)
    default:
      return err('method_not_found', `Unknown location method '${method}'`)
  }
}

/** @param {Geolocation | undefined} geolocation */
async function permission(geolocation) {
  if (!geolocation) return 'denied'
  const permissions = typeof navigator !== 'undefined' ? navigator.permissions : undefined
  if (!permissions?.query) return 'undetermined'
  try {
    const result = await permissions.query({ name: 'geolocation' })
    if (result.state === 'granted') return 'granted'
    if (result.state === 'denied') return 'denied'
    return 'undetermined'
  } catch {
    return 'undetermined'
  }
}

/**
 * @param {Geolocation | undefined} geolocation
 * @param {string} payloadJson
 */
function current(geolocation, payloadJson) {
  if (!geolocation) return Promise.resolve(err('location_unavailable', 'Geolocation is not available'))
  const high = payloadJson.includes('"high"')
  return new Promise((resolve) => {
    geolocation.getCurrentPosition(
      (position) => {
        const fix = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }
        lastFix.current = fix
        resolve(ok(fix))
      },
      (error) => resolve(err(error.code === 1 ? 'permission_denied' : 'location_unavailable', error.message)),
      { enableHighAccuracy: high, timeout: 15000, maximumAge: 0 },
    )
  })
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
