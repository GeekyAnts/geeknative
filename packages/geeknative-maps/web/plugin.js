import { clampCamera } from './camera.js'

/** Camera, markers, and events shared by `mapsPlugin` and `MapView`. */

const empty = () => ({
  camera: { latitude: 0, longitude: 0, zoom: 2 },
  markers: [],
  events: [],
})

let snapshot = empty()
/** @type {Set<() => void>} */
const listeners = new Set()

export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getSnapshot() {
  return snapshot
}

/** Clears the session. Tests call this between cases. */
export function resetSession() {
  snapshot = empty()
  emit()
}

/**
 * @param {string} method
 * @param {string} payloadJson
 * @returns {string}
 */
export function mapsPlugin(method, payloadJson) {
  switch (method) {
    case 'set_camera':
      return setCamera(payloadJson)
    case 'get_camera':
      return ok(snapshot.camera)
    case 'set_markers':
      return setMarkers(payloadJson)
    case 'get_markers':
      return ok(snapshot.markers)
    case 'take_events': {
      const events = snapshot.events
      snapshot = { ...snapshot, events: [] }
      emit()
      return ok(events)
    }
    default:
      return err('method_not_found', `Unknown maps method '${method}'`)
  }
}

/**
 * A person moved the map. Records `camera_move`. `set_camera` does not.
 * @param {{ latitude: number, longitude: number, zoom: number }} camera
 */
export function moveCamera(camera) {
  const next = clampCamera(camera)
  snapshot = {
    ...snapshot,
    camera: next,
    events: [...snapshot.events, { kind: 'camera_move', latitude: next.latitude, longitude: next.longitude, zoom: next.zoom }],
  }
  emit()
  return next
}

/**
 * @param {{ id: string, latitude: number, longitude: number, title?: string }} marker
 */
export function clickMarker(marker) {
  snapshot = {
    ...snapshot,
    events: [...snapshot.events, {
      kind: 'marker_click',
      id: marker.id,
      latitude: marker.latitude,
      longitude: marker.longitude,
      title: marker.title ?? '',
    }],
  }
  emit()
}

/**
 * @param {number} latitude
 * @param {number} longitude
 */
export function clickMap(latitude, longitude) {
  const point = clampCamera({ latitude, longitude, zoom: snapshot.camera.zoom })
  snapshot = {
    ...snapshot,
    events: [...snapshot.events, { kind: 'map_click', latitude: point.latitude, longitude: point.longitude }],
  }
  emit()
}

/** @param {string} payloadJson */
function setCamera(payloadJson) {
  const camera = readCamera(payloadJson)
  if (!camera) return err('invalid_payload', 'set_camera needs latitude, longitude, and zoom')
  snapshot = { ...snapshot, camera: clampCamera(camera) }
  emit()
  return ok(null)
}

/** @param {string} payloadJson */
function setMarkers(payloadJson) {
  let payload
  try {
    payload = JSON.parse(payloadJson)
  } catch {
    return err('invalid_payload', 'set_markers needs a marker array')
  }
  if (!Array.isArray(payload)) return err('invalid_payload', 'set_markers needs a marker array')
  /** @type {{ id: string, latitude: number, longitude: number, title: string }[]} */
  const markers = []
  for (const item of payload) {
    if (!item || typeof item.id !== 'string' || item.id === '' || !Number.isFinite(item.latitude) || !Number.isFinite(item.longitude)) {
      return err('invalid_payload', 'each marker needs an id, latitude, and longitude')
    }
    const point = clampCamera({ latitude: item.latitude, longitude: item.longitude, zoom: 2 })
    markers.push({
      id: item.id,
      latitude: point.latitude,
      longitude: point.longitude,
      title: typeof item.title === 'string' ? item.title : '',
    })
  }
  snapshot = { ...snapshot, markers }
  emit()
  return ok(null)
}

/** @param {string} payloadJson */
function readCamera(payloadJson) {
  try {
    const payload = JSON.parse(payloadJson)
    if (!payload || !Number.isFinite(payload.latitude) || !Number.isFinite(payload.longitude) || !Number.isFinite(payload.zoom)) return null
    return payload
  } catch {
    return null
  }
}

function emit() {
  for (const listener of listeners) listener()
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
