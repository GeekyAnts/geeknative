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
      async (position) => {
        const fix = await namedFix({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        })
        lastFix.current = fix
        resolve(ok(fix))
      },
      (error) => resolve(err(error.code === 1 ? 'permission_denied' : 'location_unavailable', error.message)),
      { enableHighAccuracy: high, timeout: 15000, maximumAge: 0 },
    )
  })
}

/**
 * @param {{ latitude: number, longitude: number, accuracy: number }} coords
 */
async function namedFix(coords) {
  return { ...coords, name: await reverseGeocode(coords.latitude, coords.longitude) }
}

/**
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<string | null>}
 */
async function reverseGeocode(latitude, longitude) {
  if (typeof fetch !== 'function') return null
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : undefined
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(latitude))}&lon=${encodeURIComponent(String(longitude))}`
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    })
    if (!response.ok) return null
    return placeName(await response.json())
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * @param {unknown} body
 * @returns {string | null}
 */
export function placeName(body) {
  if (!body || typeof body !== 'object') return null
  const record = /** @type {{ name?: unknown, display_name?: unknown, address?: Record<string, unknown> }} */ (body)
  const address = record.address && typeof record.address === 'object' ? record.address : {}
  return joinPlaceName(
    firstString(address.city, address.town, address.village, address.municipality, address.suburb, record.name),
    firstString(address.state, address.region, address.county),
    firstString(address.country),
    firstString(record.display_name, record.name),
  )
}

/**
 * @param {...unknown} values
 * @returns {string | null}
 */
function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

/**
 * @param {string | null} locality
 * @param {string | null} region
 * @param {string | null} country
 * @param {string | null} fallback
 * @returns {string | null}
 */
function joinPlaceName(locality, region, country, fallback) {
  /** @type {string[]} */
  const parts = []
  for (const value of [locality, region, country, fallback]) {
    if (!value || parts.includes(value)) continue
    parts.push(value)
    if (parts.length === 3) break
  }
  return parts.length ? parts.join(', ') : null
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
