/**
 * Host plugin for `geeknative_sensors`. One function, same JSON envelope as a native module.
 * Safe during server rendering: there is no window, so sensors read as unavailable.
 * This mirrors expo-sensors. Web magnetometer, barometer, light, uncalibrated magnetometer,
 * and pedometer cannot run. Accelerometer uses `deviceorientation`. Gyroscope uses
 * `devicemotion.accelerationIncludingGravity`. Device motion leaves `rotation` null.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function sensorsPlugin(method, payloadJson) {
  try {
    return await dispatch(method, payloadJson)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sensor host failed'
    return err('internal', message)
  }
}

const DEVICE_SENSORS = [
  'magnetometer_uncalibrated',
  'light_sensor',
  'device_motion',
  'accelerometer',
  'gyroscope',
  'magnetometer',
  'barometer',
]
const DEVICE_OPS = new Set([
  'is_available',
  'get_permissions',
  'request_permissions',
  'set_update_interval',
  'add_listener',
  'remove_subscription',
  'remove_all_listeners',
  'has_listeners',
  'get_listener_count',
  'take_updates',
])
const PEDOMETER_OPS = new Set([
  'is_available',
  'get_permissions',
  'request_permissions',
  'get_step_count',
  'watch_step_count',
  'remove_subscription',
  'take_updates',
])

const SCALAR = Math.PI / 180
const BUFFER_LIMIT = 256

/** @type {Map<string, { ids: Set<string>, samples: unknown[] }>} */
const sessions = new Map()
/** @type {'unknown' | 'granted' | 'denied'} */
let motionPermission = 'unknown'
/** @type {Map<string, (event: unknown) => void>} */
const windowListeners = new Map()

/**
 * @param {string} method
 * @param {string} payloadJson
 */
async function dispatch(method, payloadJson) {
  const parsed = splitMethod(method)
  if (!parsed) return err('method_not_found', `Unknown sensors method '${method}'`)
  const payload = readPayload(payloadJson)
  if (parsed.sensor === 'pedometer') return pedometer(parsed.op, payload)
  return deviceSensor(parsed.sensor, parsed.op, payload)
}

/**
 * @param {string} method
 * @returns {{ sensor: string, op: string } | null}
 */
function splitMethod(method) {
  if (method.startsWith('pedometer_')) {
    const op = method.slice('pedometer_'.length)
    return PEDOMETER_OPS.has(op) ? { sensor: 'pedometer', op } : null
  }
  for (const sensor of DEVICE_SENSORS) {
    const prefix = `${sensor}_`
    if (method.startsWith(prefix)) {
      const op = method.slice(prefix.length)
      return DEVICE_OPS.has(op) ? { sensor, op } : null
    }
  }
  return null
}

/** @param {string} payloadJson */
function readPayload(payloadJson) {
  if (!payloadJson) return {}
  try {
    const value = JSON.parse(payloadJson)
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

/**
 * @param {string} sensor
 * @param {string} op
 * @param {Record<string, unknown>} payload
 */
async function deviceSensor(sensor, op, payload) {
  if (op === 'is_available') return ok(await available(sensor))
  if (op === 'get_permissions') return ok(await currentPermission(sensor))
  if (op === 'request_permissions') return requestPermission(sensor)
  if (op === 'set_update_interval') {
    return err('unavailable', 'The browser cannot set a sensor update interval.')
  }
  if (op === 'add_listener') return addListener(sensor)
  if (op === 'remove_subscription') return removeSubscription(sensor, payload.id)
  if (op === 'remove_all_listeners') return removeAll(sensor)
  if (op === 'has_listeners') return ok(session(sensor).ids.size > 0)
  if (op === 'get_listener_count') return ok(session(sensor).ids.size)
  if (op === 'take_updates') return ok(drain(sensor))
  return err('method_not_found', `Unknown sensors method '${sensor}_${op}'`)
}

/**
 * @param {string} op
 * @param {Record<string, unknown>} payload
 */
async function pedometer(op, payload) {
  if (op === 'is_available') return ok(false)
  if (op === 'get_permissions' || op === 'request_permissions') return ok(grantedPermission(true))
  if (op === 'get_step_count') {
    const rangeError = stepRange(payload)
    if (rangeError) return rangeError
    return err('unavailable', 'Pedometer step history is not available in the browser.')
  }
  if (op === 'watch_step_count' || op === 'remove_subscription' || op === 'take_updates') {
    return err('unavailable', 'The pedometer is not available in the browser.')
  }
  return err('method_not_found', `Unknown sensors method 'pedometer_${op}'`)
}

/** @param {string} sensor */
async function available(sensor) {
  if (sensor === 'magnetometer' || sensor === 'magnetometer_uncalibrated' || sensor === 'barometer' || sensor === 'light_sensor') {
    return false
  }
  const win = browserWindow()
  if (!win) return false
  if (sensor === 'accelerometer') return typeof globalThis.DeviceOrientationEvent === 'function' && (await motionAllowed())
  if (sensor === 'gyroscope' || sensor === 'device_motion') {
    return typeof globalThis.DeviceMotionEvent === 'function' && (await motionAllowed())
  }
  return false
}

/** Motion is usable when the page does not need a gesture-gated permission, or that permission is granted. */
async function motionAllowed() {
  if (requestPermissionFn()) return motionPermission === 'granted'
  if (isIos()) return false
  return true
}

/** @param {string} sensor */
async function currentPermission(sensor) {
  if (!usesMotionPermission(sensor)) return grantedPermission(true)
  const win = browserWindow()
  if (!win) return undeterminedPermission()
  if (motionPermission === 'granted') return grantedPermission(true)
  if (motionPermission === 'denied') return deniedPermission(false)
  if (requestPermissionFn()) return undeterminedPermission()
  if (isIos()) return deniedPermission(true)
  return grantedPermission(true)
}

/** @param {string} sensor */
async function requestPermission(sensor) {
  if (!usesMotionPermission(sensor)) return ok(grantedPermission(true))
  const win = browserWindow()
  if (!win) return err('unavailable', 'Sensor permission is not available during server rendering.')
  const request = requestPermissionFn()
  if (!request) {
    if (isIos()) {
      motionPermission = 'denied'
      return ok(deniedPermission(false))
    }
    motionPermission = 'granted'
    return ok(grantedPermission(false))
  }
  try {
    const status = await request()
    if (status === 'granted') {
      motionPermission = 'granted'
      return ok(grantedPermission(false))
    }
    if (status === 'denied') {
      motionPermission = 'denied'
      return ok(deniedPermission(false))
    }
    return ok(undeterminedPermission())
  } catch (error) {
    const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : ''
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return err('not_allowed', 'Sensor permission must be requested during a user gesture.')
    }
    const message = error instanceof Error ? error.message : 'Sensor permission was denied.'
    return err('not_allowed', message)
  }
}

/** @param {string} sensor */
function usesMotionPermission(sensor) {
  return sensor === 'accelerometer' || sensor === 'gyroscope' || sensor === 'device_motion'
}

/** @param {string} sensor */
async function addListener(sensor) {
  if (!(await available(sensor))) {
    const permission = await currentPermission(sensor)
    if (usesMotionPermission(sensor) && permission.granted === false && browserWindow() && eventExists(sensor)) {
      return err('permission_denied', 'Motion permission was denied.')
    }
    return err('unavailable', `${sensorLabel(sensor)} is not available.`)
  }
  const id = nextId()
  const state = session(sensor)
  state.ids.add(id)
  attach(sensor)
  return ok({ id })
}

/** @param {string} sensor */
function eventExists(sensor) {
  if (sensor === 'accelerometer') return typeof globalThis.DeviceOrientationEvent === 'function'
  if (sensor === 'gyroscope' || sensor === 'device_motion') return typeof globalThis.DeviceMotionEvent === 'function'
  return false
}

/**
 * @param {string} sensor
 * @param {unknown} id
 */
function removeSubscription(sensor, id) {
  if (typeof id !== 'string' || !id) return err('invalid_subscription', 'Subscription id is required.')
  const state = session(sensor)
  state.ids.delete(id)
  if (state.ids.size === 0) detach(sensor)
  return ok(null)
}

/** @param {string} sensor */
function removeAll(sensor) {
  const state = session(sensor)
  state.ids.clear()
  detach(sensor)
  return ok(null)
}

/** @param {string} sensor */
function session(sensor) {
  let state = sessions.get(sensor)
  if (!state) {
    state = { ids: new Set(), samples: [] }
    sessions.set(sensor, state)
  }
  return state
}

/** @param {string} sensor */
function drain(sensor) {
  const state = session(sensor)
  const samples = state.samples
  state.samples = []
  return samples
}

/** @param {string} sensor @param {unknown} sample */
function pushSample(sensor, sample) {
  const state = session(sensor)
  if (state.ids.size === 0) return
  state.samples.push(sample)
  if (state.samples.length > BUFFER_LIMIT) {
    state.samples.splice(0, state.samples.length - BUFFER_LIMIT)
  }
}

/** @param {string} sensor */
function attach(sensor) {
  const win = browserWindow()
  if (!win || typeof win.addEventListener !== 'function') return
  const eventName = sensor === 'accelerometer' ? 'deviceorientation' : 'devicemotion'
  if (windowListeners.has(eventName)) return
  const listener = eventName === 'deviceorientation' ? onOrientation : onMotion
  windowListeners.set(eventName, listener)
  win.addEventListener(eventName, listener)
}

/** @param {string} sensor */
function detach(sensor) {
  const eventName = sensor === 'accelerometer' ? 'deviceorientation' : 'devicemotion'
  if (eventName === 'devicemotion') {
    if (session('gyroscope').ids.size > 0 || session('device_motion').ids.size > 0) return
  }
  const win = browserWindow()
  const listener = windowListeners.get(eventName)
  if (win && listener && typeof win.removeEventListener === 'function') {
    win.removeEventListener(eventName, listener)
  }
  windowListeners.delete(eventName)
}

/** @param {unknown} event */
function onOrientation(event) {
  const record = asRecord(event)
  if (!record) return
  const alpha = record.alpha
  const beta = record.beta
  const gamma = record.gamma
  if (typeof alpha !== 'number' || typeof beta !== 'number' || typeof gamma !== 'number') return
  pushSample('accelerometer', {
    x: gamma * SCALAR,
    y: beta * SCALAR,
    z: alpha * SCALAR,
    timestamp: stamp(record),
  })
}

/** @param {unknown} event */
function onMotion(event) {
  const record = asRecord(event)
  if (!record) return
  const timestamp = stamp(record)
  const gravity = asRecord(record.accelerationIncludingGravity)
  if (gravity) {
    pushSample('gyroscope', {
      x: finite(gravity.x),
      y: finite(gravity.y),
      z: finite(gravity.z),
      timestamp,
    })
  }
  const rate = asRecord(record.rotationRate)
  pushSample('device_motion', {
    acceleration: vector(asRecord(record.acceleration), timestamp),
    acceleration_including_gravity: vector(gravity, timestamp),
    rotation: null,
    rotation_rate: rate
      ? {
          alpha: finite(rate.alpha),
          beta: finite(rate.beta),
          gamma: finite(rate.gamma),
          timestamp,
        }
      : null,
    interval: typeof record.interval === 'number' ? record.interval : 0,
    orientation: orientationOf(browserWindow()),
  })
}

/**
 * @param {Record<string, unknown> | null} raw
 * @param {number} timestamp
 */
function vector(raw, timestamp) {
  if (!raw) return null
  return { x: finite(raw.x), y: finite(raw.y), z: finite(raw.z), timestamp }
}

/** @param {unknown} value */
function asRecord(value) {
  if (!value || typeof value !== 'object') return null
  return /** @type {Record<string, unknown>} */ (value)
}

/** @param {unknown} value */
function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** @param {Record<string, unknown>} record */
function stamp(record) {
  return typeof record.timeStamp === 'number' ? record.timeStamp / 1000 : 0
}

/** @param {Record<string, unknown> | null} win */
function orientationOf(win) {
  const value = win && typeof win.orientation === 'number' ? win.orientation : 0
  if (value === 0 || value === 90 || value === 180 || value === -90) return value
  return 0
}

/** @param {Record<string, unknown>} payload @returns {string | null} */
function stepRange(payload) {
  const start = payload.start
  const end = payload.end
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) {
    return err('invalid_range', 'Pedometer start and end must be unix milliseconds.')
  }
  if (start > end) return err('invalid_range', 'Pedometer start must precede end.')
  return null
}

function requestPermissionFn() {
  const motion = globalThis.DeviceMotionEvent
  const orientation = globalThis.DeviceOrientationEvent
  if (motion && typeof motion.requestPermission === 'function') return motion.requestPermission.bind(motion)
  if (orientation && typeof orientation.requestPermission === 'function') {
    return orientation.requestPermission.bind(orientation)
  }
  return null
}

function isIos() {
  const nav = globalThis.navigator
  const agent = nav && typeof nav.userAgent === 'string' ? nav.userAgent : ''
  return /iPad|iPhone|iPod/.test(agent)
}

function browserWindow() {
  const win = globalThis.window
  if (!win || typeof win !== 'object') return null
  return /** @type {Record<string, unknown>} */ (win)
}

function nextId() {
  const cryptoApi = globalThis.crypto
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID()
  return `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/** @param {string} sensor */
function sensorLabel(sensor) {
  return sensor.split('_').join(' ')
}

/** @param {boolean} canAskAgain */
function grantedPermission(canAskAgain) {
  return { status: 'granted', expires: 'never', granted: true, can_ask_again: canAskAgain }
}

function undeterminedPermission() {
  return { status: 'undetermined', expires: 'never', granted: false, can_ask_again: true }
}

/** @param {boolean} canAskAgain */
function deniedPermission(canAskAgain) {
  return { status: 'denied', expires: 'never', granted: false, can_ask_again: canAskAgain }
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
