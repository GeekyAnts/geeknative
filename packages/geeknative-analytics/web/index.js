/**
 * Host plugin for `geeknative_analytics`. One function, same JSON envelope as a native module.
 * Calls fan out to every provider registered with `registerAnalyticsProvider`.
 * Google Analytics is `configureGoogleAnalytics`.
 */

const NAME_MESSAGE = 'name must be 1 to 40 characters, start with a letter, and contain only letters, digits, and underscores'
const EVENT_METHODS = new Set(['track', 'screen', 'identify', 'set_user_property'])

/** @type {AnalyticsProvider[]} */
const providers = []
let collectionEnabled = true
/** @type {AnalyticsProvider | null} */
let googleProvider = null

/**
 * @typedef {string | number | boolean} AnalyticsValue
 * @typedef {{
 *   track: (name: string, params: Record<string, AnalyticsValue>) => void,
 *   screen: (name: string, params: Record<string, AnalyticsValue>) => void,
 *   identify: (userId: string | null) => void,
 *   setUserProperty: (name: string, value: AnalyticsValue) => void,
 *   reset: () => void,
 *   setCollectionEnabled: (enabled: boolean) => void,
 * }} AnalyticsProvider
 */

/**
 * Adds a provider. A later platform implements this same shape and is registered once.
 * @param {AnalyticsProvider} provider
 */
export function registerAnalyticsProvider(provider) {
  providers.push(provider)
}

/**
 * Registers Google Analytics 4 through gtag when `measurementId` is non-empty.
 * An empty id does not inject the script and does not register a provider.
 * @param {string | null | undefined} measurementId
 */
export function configureGoogleAnalytics(measurementId) {
  if (typeof measurementId !== 'string' || measurementId.trim() === '') return
  const id = measurementId.trim()
  ensureGtag(id)
  if (googleProvider) return
  googleProvider = createGoogleProvider(id)
  providers.push(googleProvider)
}

/** Drops registered providers. Tests use this between cases. */
export function clearAnalyticsProviders() {
  providers.length = 0
  collectionEnabled = true
  googleProvider = null
}

/**
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function analyticsPlugin(method, payloadJson) {
  const parsed = parse(method, payloadJson)
  if (parsed.error) return parsed.error
  if (providers.length === 0) return err('not_configured', 'No analytics provider is registered')
  if (!collectionEnabled && EVENT_METHODS.has(method)) return ok(null)
  for (const provider of providers) deliver(provider, method, parsed.value)
  return ok(null)
}

/**
 * @param {string} method
 * @param {string} payloadJson
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: Parsed }}
 */
function parse(method, payloadJson) {
  /** @type {Record<string, unknown>} */
  let payload = {}
  if (payloadJson) {
    try {
      const value = JSON.parse(payloadJson)
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return fail('invalid_payload', 'Analytics payload is not JSON')
      }
      payload = value
    } catch {
      return fail('invalid_payload', 'Analytics payload is not JSON')
    }
  }
  switch (method) {
    case 'track':
    case 'screen':
      return parseEvent(payload)
    case 'identify':
      return parseIdentify(payload)
    case 'set_user_property':
      return parseProperty(payload)
    case 'reset':
      return { value: { kind: 'reset' } }
    case 'set_collection_enabled':
      return parseCollection(payload)
    default:
      return fail('method_not_found', `Unknown analytics method '${method}'`)
  }
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: Parsed }}
 */
function parseEvent(payload) {
  if (typeof payload.name !== 'string' || !validName(payload.name)) return fail('invalid_payload', NAME_MESSAGE)
  const params = parseParams(payload.params)
  if (params.error) return params
  return { value: { kind: 'event', name: payload.name, params: params.value } }
}

/**
 * @param {unknown} raw
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: Record<string, AnalyticsValue> }}
 */
function parseParams(raw) {
  if (raw == null) return { value: {} }
  if (typeof raw !== 'object' || Array.isArray(raw)) return fail('invalid_payload', 'params must be an object')
  const entries = Object.entries(raw)
  if (entries.length > 25) return fail('invalid_payload', 'at most 25 params')
  /** @type {Record<string, AnalyticsValue>} */
  const params = {}
  for (const [key, value] of entries) {
    if (!validName(key)) return fail('invalid_payload', NAME_MESSAGE)
    const parsed = parseValue(value)
    if (parsed.error) return parsed
    params[key] = parsed.value
  }
  return { value: params }
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: Parsed }}
 */
function parseIdentify(payload) {
  if (!Object.prototype.hasOwnProperty.call(payload, 'user_id')) {
    return fail('invalid_payload', 'user id must be a string or null')
  }
  const userId = payload.user_id
  if (userId === null) return { value: { kind: 'identify', userId: null } }
  if (typeof userId !== 'string' || userId.length === 0 || userId.length > 100) {
    return fail('invalid_payload', 'user id must be 1 to 100 characters')
  }
  return { value: { kind: 'identify', userId } }
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: Parsed }}
 */
function parseProperty(payload) {
  if (typeof payload.name !== 'string' || !validName(payload.name)) return fail('invalid_payload', NAME_MESSAGE)
  const value = parseValue(payload.value)
  if (value.error) return value
  return { value: { kind: 'property', name: payload.name, value: value.value } }
}

/**
 * @param {Record<string, unknown>} payload
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: Parsed }}
 */
function parseCollection(payload) {
  if (typeof payload.enabled !== 'boolean') return fail('invalid_payload', 'enabled must be a bool')
  return { value: { kind: 'collection', enabled: payload.enabled } }
}

/**
 * @param {unknown} value
 * @returns {{ error: string, value?: undefined } | { error?: undefined, value: AnalyticsValue }}
 */
function parseValue(value) {
  if (typeof value === 'string') {
    if (value.length > 100) return fail('invalid_payload', 'string values must be at most 100 characters')
    return { value }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return fail('invalid_payload', 'numbers must be finite')
    return { value }
  }
  if (typeof value === 'boolean') return { value }
  return fail('invalid_payload', 'param values must be a string, number, or bool')
}

/** @param {string} name */
function validName(name) {
  return /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)
}

/**
 * @param {AnalyticsProvider} provider
 * @param {string} method
 * @param {Parsed} parsed
 */
function deliver(provider, method, parsed) {
  switch (parsed.kind) {
    case 'event':
      if (method === 'screen') provider.screen(parsed.name, parsed.params)
      else provider.track(parsed.name, parsed.params)
      break
    case 'identify':
      provider.identify(parsed.userId)
      break
    case 'property':
      provider.setUserProperty(parsed.name, parsed.value)
      break
    case 'reset':
      provider.reset()
      break
    case 'collection':
      collectionEnabled = parsed.enabled
      provider.setCollectionEnabled(parsed.enabled)
      break
    default:
      break
  }
}

/** @param {string} measurementId */
function ensureGtag(measurementId) {
  const root = globalDocument()
  if (!root?.head || typeof root.createElement !== 'function') return
  if (root.getElementById?.('geeknative-gtag')) return
  const script = root.createElement('script')
  script.id = 'geeknative-gtag'
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`
  root.head.appendChild(script)
  const win = globalWindow()
  if (!win) return
  win.dataLayer = win.dataLayer || []
  if (typeof win.gtag !== 'function') {
    win.gtag = function gtag() {
      win.dataLayer.push(arguments)
    }
  }
  win.gtag('js', new Date())
  win.gtag('config', measurementId)
}

/** @param {string} measurementId @returns {AnalyticsProvider} */
function createGoogleProvider(measurementId) {
  return {
    track(name, params) {
      callGtag('event', name, params)
    },
    screen(name, params) {
      callGtag('event', 'screen_view', { ...params, screen_name: name })
    },
    identify(userId) {
      callGtag('set', { user_id: userId })
    },
    setUserProperty(name, value) {
      callGtag('set', 'user_properties', { [name]: value })
    },
    reset() {
      callGtag('set', { user_id: null })
    },
    setCollectionEnabled(enabled) {
      const win = globalWindow()
      if (win) win[`ga-disable-${measurementId}`] = !enabled
    },
  }
}

/** @param {...unknown} args */
function callGtag(...args) {
  const win = globalWindow()
  if (win && typeof win.gtag === 'function') win.gtag(...args)
}

function globalDocument() {
  return typeof document === 'undefined' ? undefined : document
}

function globalWindow() {
  return typeof window === 'undefined' ? undefined : window
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}

/** @param {string} code @param {string} message */
function fail(code, message) {
  return { error: err(code, message) }
}

/**
 * @typedef {{ kind: 'event', name: string, params: Record<string, AnalyticsValue> }
 *   | { kind: 'identify', userId: string | null }
 *   | { kind: 'property', name: string, value: AnalyticsValue }
 *   | { kind: 'reset' }
 *   | { kind: 'collection', enabled: boolean }} Parsed
 */
