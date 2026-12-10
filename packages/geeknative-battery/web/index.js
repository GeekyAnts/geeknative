/**
 * Host plugin for `geeknative_battery`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no navigator, so the battery reads as unavailable.
 * @param {string} method
 * @param {string} _payloadJson
 * @returns {Promise<string>}
 */
export async function batteryPlugin(method, _payloadJson) {
  const battery = await readBattery()
  switch (method) {
    case 'is_available':
      return ok(battery != null)
    case 'get_battery_level':
      return ok(battery ? battery.level : -1)
    case 'get_battery_state':
      return ok(stateOf(battery))
    case 'is_low_power_mode_enabled':
      return ok(false)
    case 'get_power_state':
      return ok({
        battery_level: battery ? battery.level : -1,
        battery_state: stateOf(battery),
        low_power_mode: false,
      })
    case 'is_battery_optimization_enabled':
      return ok(false)
    default:
      return err('method_not_found', `Unknown battery method '${method}'`)
  }
}

/**
 * Chromium Battery Status API. Other browsers, and server rendering, have no battery.
 * @returns {Promise<{ level: number, charging: boolean } | null>}
 */
async function readBattery() {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined
  const getBattery = nav && typeof nav.getBattery === 'function' ? nav.getBattery.bind(nav) : undefined
  if (!getBattery) return null
  try {
    const battery = await getBattery()
    const level = typeof battery.level === 'number' ? battery.level : -1
    return { level, charging: Boolean(battery.charging) }
  } catch {
    return null
  }
}

/** @param {{ charging: boolean } | null} battery */
function stateOf(battery) {
  if (!battery) return 'unknown'
  return battery.charging ? 'charging' : 'unplugged'
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
