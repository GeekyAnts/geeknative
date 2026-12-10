/**
 * Host plugin for `geeknative_device`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no navigator, so identity fields are null.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function devicePlugin(method, payloadJson) {
  switch (method) {
    case 'get_info':
      return ok(info())
    case 'get_device_type':
      return ok(client().deviceType)
    case 'get_uptime':
    case 'get_max_memory':
      return ok(null)
    case 'get_platform_features':
      return ok([])
    case 'has_platform_feature':
      return feature(payloadJson) == null
        ? err('invalid_argument', 'feature must be a non-empty string')
        : ok(false)
    case 'is_rooted_experimental':
    case 'is_sideloading_enabled':
      return ok(false)
    default:
      return err('method_not_found', `Unknown device method '${method}'`)
  }
}

function info() {
  const current = client()
  return {
    brand: null,
    design_name: null,
    device_name: null,
    device_type: current.deviceType,
    is_device: true,
    manufacturer: null,
    model_id: null,
    model_name: current.modelName,
    os_build_fingerprint: null,
    os_build_id: null,
    os_internal_build_id: null,
    os_name: current.osName,
    os_version: current.osVersion,
    platform_api_level: null,
    product_name: null,
    supported_cpu_architectures: null,
    total_memory: null,
  }
}

function client() {
  const ua = typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : ''
  if (!ua) return { osName: null, osVersion: null, modelName: null, deviceType: 'unknown' }
  if (/SmartTV|BRAVIA|GoogleTV|AppleTV/i.test(ua)) {
    return { osName: osName(ua), osVersion: osVersion(ua), modelName: null, deviceType: 'tv' }
  }
  if (/iPad/.test(ua)) {
    return { osName: 'iPadOS', osVersion: appleVersion(ua), modelName: 'iPad', deviceType: 'tablet' }
  }
  if (/iPhone|iPod/.test(ua)) {
    return { osName: 'iOS', osVersion: appleVersion(ua), modelName: 'iPhone', deviceType: 'phone' }
  }
  if (/Android/.test(ua)) {
    const model = ua.match(/Android [^;]*;\s*([^;)]+)/)
    const modelName = model ? model[1].replace(/\s+Build\/.*/, '').trim() : ''
    return {
      osName: 'Android',
      osVersion: matchVersion(ua, /Android (\d+(?:\.\d+)*)/),
      modelName: modelName && modelName !== 'K' ? modelName : null,
      deviceType: /Mobile/.test(ua) ? 'phone' : 'tablet',
    }
  }
  return {
    osName: osName(ua),
    osVersion: osVersion(ua),
    modelName: null,
    deviceType: 'desktop',
  }
}

/** @param {string} ua */
function osName(ua) {
  if (/Windows/.test(ua)) return 'Windows'
  if (/Mac OS X/.test(ua)) return 'macOS'
  if (/CrOS/.test(ua)) return 'Chrome OS'
  if (/Android/.test(ua)) return 'Android'
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS'
  if (/Linux/.test(ua)) return 'Linux'
  return null
}

/** @param {string} ua */
function osVersion(ua) {
  if (/Windows/.test(ua)) return matchVersion(ua, /Windows NT (\d+(?:\.\d+)*)/)
  if (/Mac OS X/.test(ua)) return matchVersion(ua, /Mac OS X (\d+[._\d]*)/)
  if (/Android/.test(ua)) return matchVersion(ua, /Android (\d+(?:\.\d+)*)/)
  if (/iPhone|iPad|iPod/.test(ua)) return appleVersion(ua)
  return null
}

/** @param {string} ua */
function appleVersion(ua) {
  return matchVersion(ua, /OS (\d+[._\d]*)/)
}

/**
 * @param {string} ua
 * @param {RegExp} pattern
 */
function matchVersion(ua, pattern) {
  const match = ua.match(pattern)
  return match ? match[1].replace(/_/g, '.') : null
}

/** @param {string} payloadJson */
function feature(payloadJson) {
  try {
    const payload = JSON.parse(payloadJson)
    return payload && typeof payload.feature === 'string' && payload.feature ? payload.feature : null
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
