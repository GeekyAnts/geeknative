const MAX_SPEECH_INPUT_LENGTH = 32767

/**
 * Host plugin for `geeknative_speech`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no speechSynthesis, so speak returns an error.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function speechPlugin(method, payloadJson) {
  const synth = speechSynthesis()
  switch (method) {
    case 'speak':
      return speak(synth, payloadJson)
    case 'stop':
      if (!synth) return err('speech_unavailable', 'Speech synthesis is not available')
      synth.cancel()
      return ok(null)
    case 'pause':
      if (!synth) return err('speech_unavailable', 'Speech synthesis is not available')
      synth.pause()
      return ok(null)
    case 'resume':
      if (!synth) return err('speech_unavailable', 'Speech synthesis is not available')
      synth.resume()
      return ok(null)
    case 'is_speaking':
      return ok(Boolean(synth && (synth.speaking || synth.paused)))
    case 'get_voices':
      if (!synth) return ok([])
      return ok((await loadVoices(synth)).map(voiceRecord))
    default:
      return err('method_not_found', `Unknown speech method '${method}'`)
  }
}

/** @returns {SpeechSynthesis | undefined} */
function speechSynthesis() {
  if (typeof window === 'undefined') return undefined
  return window.speechSynthesis
}

/**
 * @param {SpeechSynthesis | undefined} synth
 * @param {string} payloadJson
 */
async function speak(synth, payloadJson) {
  if (!synth) return err('speech_unavailable', 'Speech synthesis is not available')
  const payload = parse(payloadJson)
  if (typeof payload === 'string') return payload
  const text = typeof payload.text === 'string' ? payload.text : null
  if (text === null) return err('invalid_payload', 'speak needs text')
  if (text.length > MAX_SPEECH_INPUT_LENGTH) {
    return err('input_too_long', `text is longer than the ${MAX_SPEECH_INPUT_LENGTH} character limit`)
  }
  const message = new SpeechSynthesisUtterance(text)
  if (typeof payload.rate === 'number') message.rate = payload.rate
  if (typeof payload.pitch === 'number') message.pitch = payload.pitch
  if (typeof payload.language === 'string') message.lang = payload.language
  if (typeof payload.volume === 'number') message.volume = clamp(payload.volume, 0, 1)
  if (typeof payload.voice === 'string') {
    const voices = await loadVoices(synth)
    const index = Math.max(0, voices.findIndex((voice) => voice.voiceURI === payload.voice))
    const match = voices[index]
    if (match) message.voice = match
  }
  synth.speak(message)
  return ok(null)
}

/**
 * @param {SpeechSynthesis} synth
 * @returns {Promise<SpeechSynthesisVoice[]>}
 */
function loadVoices(synth) {
  const ready = synth.getVoices()
  if (ready.length > 0) return Promise.resolve(ready)
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      synth.onvoiceschanged = null
      resolve(synth.getVoices())
    }
    synth.onvoiceschanged = finish
    setTimeout(finish, 50)
  })
}

/** @param {SpeechSynthesisVoice} voice */
function voiceRecord(voice) {
  return {
    identifier: voice.voiceURI,
    name: voice.name,
    quality: 'Default',
    language: voice.lang,
  }
}

/** @param {string} payloadJson */
function parse(payloadJson) {
  try {
    const value = JSON.parse(payloadJson || '{}')
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return err('invalid_payload', 'Speech payload must be an object')
    }
    return value
  } catch {
    return err('invalid_payload', 'Speech payload is not JSON')
  }
}

/** @param {number} value @param {number} min @param {number} max */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
