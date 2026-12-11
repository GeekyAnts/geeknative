/** Player state shared by `videoPlugin` and `VideoView`. */

const idle = () => ({
  uri: null,
  playing: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  muted: false,
  loop: false,
  playbackRate: 1,
  status: 'idle',
  error: null,
})

let state = idle()
/** @type {HTMLVideoElement | null} */
let element = null

/** Clears the player. Tests call this between cases. */
export function resetSession() {
  if (element) {
    element.pause?.()
    element.removeAttribute?.('src')
    element.load?.()
    element.__geeknativeUri = null
  }
  element = null
  state = idle()
}

/**
 * The element `VideoView` mounts. Created on the first playback call in a browser.
 * @returns {HTMLVideoElement | null}
 */
export function ensureElement() {
  if (element) return element
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null
  const video = document.createElement('video')
  video.playsInline = true
  video.preload = 'auto'
  video.addEventListener('loadedmetadata', () => {
    const duration = Number.isFinite(video.duration) ? video.duration : 0
    state = {
      ...state,
      duration,
      currentTime: clampTime(state.currentTime, duration),
      status: 'readyToPlay',
      error: null,
    }
    apply()
  })
  video.addEventListener('error', () => {
    state = { ...state, status: 'error', playing: false, error: 'The video could not be played' }
  })
  video.addEventListener('timeupdate', () => {
    state = { ...state, currentTime: video.currentTime || 0 }
  })
  video.addEventListener('ended', () => {
    if (!state.loop) state = { ...state, playing: false }
  })
  element = video
  return video
}

/**
 * Host plugin for `geeknative_video`. One function, same JSON envelope as a native module.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {string}
 */
export function videoPlugin(method, payloadJson) {
  switch (method) {
    case 'replace':
      return replace(payloadJson)
    case 'play':
      return play()
    case 'pause':
      return pause()
    case 'replay':
      return replay()
    case 'seek_by':
      return seekBy(payloadJson)
    case 'set_current_time':
      return setCurrentTime(payloadJson)
    case 'set_volume':
      return setVolume(payloadJson)
    case 'set_muted':
      return setMuted(payloadJson)
    case 'set_loop':
      return setLoop(payloadJson)
    case 'set_playback_rate':
      return setRate(payloadJson)
    case 'get_status':
      return ok(snapshot())
    default:
      return err('method_not_found', `Unknown video method '${method}'`)
  }
}

/** @param {string} payloadJson */
function replace(payloadJson) {
  const payload = objectPayload(payloadJson)
  if (typeof payload === 'string') return payload
  if (!Object.prototype.hasOwnProperty.call(payload, 'uri')) {
    return err('invalid_payload', 'replace needs a uri')
  }
  if (payload.uri === null) {
    state = { ...idle(), volume: state.volume, muted: state.muted, loop: state.loop, playbackRate: state.playbackRate }
    apply()
    return ok(null)
  }
  if (typeof payload.uri !== 'string' || payload.uri.length === 0) {
    return err('invalid_payload', 'replace needs a uri')
  }
  state = {
    ...state,
    uri: payload.uri,
    status: 'loading',
    duration: 0,
    currentTime: 0,
    error: null,
  }
  ensureElement()
  apply()
  return ok(null)
}

function play() {
  if (!state.uri) return err('no_source', 'play needs a video source')
  state = { ...state, playing: true }
  ensureElement()
  apply()
  return ok(null)
}

function pause() {
  state = { ...state, playing: false }
  apply()
  return ok(null)
}

function replay() {
  if (!state.uri) return err('no_source', 'replay needs a video source')
  state = { ...state, currentTime: 0, playing: true }
  ensureElement()
  apply()
  return ok(null)
}

/** @param {string} payloadJson */
function seekBy(payloadJson) {
  const seconds = numberField(payloadJson, 'seconds')
  if (typeof seconds === 'string') return seconds
  return seekTo(state.currentTime + seconds)
}

/** @param {string} payloadJson */
function setCurrentTime(payloadJson) {
  const seconds = numberField(payloadJson, 'seconds')
  if (typeof seconds === 'string') return seconds
  return seekTo(seconds)
}

/** @param {number} seconds */
function seekTo(seconds) {
  state = { ...state, currentTime: clampTime(seconds, state.duration) }
  apply()
  return ok(null)
}

/** @param {string} payloadJson */
function setVolume(payloadJson) {
  const volume = numberField(payloadJson, 'volume')
  if (typeof volume === 'string') return volume
  state = { ...state, volume: clamp(volume, 0, 1) }
  apply()
  return ok(null)
}

/** @param {string} payloadJson */
function setMuted(payloadJson) {
  const payload = objectPayload(payloadJson)
  if (typeof payload === 'string') return payload
  if (typeof payload.muted !== 'boolean') return err('invalid_payload', 'set_muted needs muted')
  state = { ...state, muted: payload.muted }
  apply()
  return ok(null)
}

/** @param {string} payloadJson */
function setLoop(payloadJson) {
  const payload = objectPayload(payloadJson)
  if (typeof payload === 'string') return payload
  if (typeof payload.loop !== 'boolean') return err('invalid_payload', 'set_loop needs loop')
  state = { ...state, loop: payload.loop }
  apply()
  return ok(null)
}

/** @param {string} payloadJson */
function setRate(payloadJson) {
  const rate = numberField(payloadJson, 'rate')
  if (typeof rate === 'string') return rate
  state = { ...state, playbackRate: clamp(rate, 0, 16) }
  apply()
  return ok(null)
}

function apply() {
  const video = element
  if (!video) return
  if (state.uri) {
    if (video.__geeknativeUri !== state.uri) {
      video.src = state.uri
      video.__geeknativeUri = state.uri
      video.load?.()
    }
  } else if (video.__geeknativeUri) {
    video.removeAttribute?.('src')
    video.load?.()
    video.__geeknativeUri = null
  }
  video.volume = state.volume
  video.muted = state.muted
  video.loop = state.loop
  const rate = state.playbackRate > 0 ? state.playbackRate : 1
  video.playbackRate = rate
  if (Math.abs((video.currentTime || 0) - state.currentTime) > 0.25) {
    try {
      video.currentTime = state.currentTime
    } catch {
      // The element rejects a seek until metadata arrives.
    }
  }
  if (state.playing) {
    const pending = video.play?.()
    if (pending && typeof pending.catch === 'function') pending.catch(() => {})
  } else {
    video.pause?.()
  }
}

function snapshot() {
  /** @type {Record<string, unknown>} */
  const body = {
    status: state.status,
    playing: state.playing,
    current_time: state.currentTime,
    duration: state.duration,
    volume: state.volume,
    muted: state.muted,
    loop: state.loop,
    playback_rate: state.playbackRate,
  }
  if (state.uri) body.uri = state.uri
  if (state.error) body.error = state.error
  return body
}

/**
 * @param {number} seconds
 * @param {number} duration
 */
function clampTime(seconds, duration) {
  const start = Math.max(0, seconds)
  if (duration > 0) return Math.min(duration, start)
  return start
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** @param {string} payloadJson @param {string} key @returns {number | string} */
function numberField(payloadJson, key) {
  const payload = objectPayload(payloadJson)
  if (typeof payload === 'string') return payload
  if (typeof payload[key] !== 'number' || !Number.isFinite(payload[key])) {
    return err('invalid_payload', `${key} must be a number`)
  }
  return payload[key]
}

/** @param {string} payloadJson */
function objectPayload(payloadJson) {
  try {
    const value = JSON.parse(payloadJson || '{}')
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return err('invalid_payload', 'Video payload must be an object')
    }
    return value
  } catch {
    return err('invalid_payload', 'Video payload is not JSON')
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
