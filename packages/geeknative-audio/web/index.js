/**
 * Host plugin for `geeknative_audio`. One function, same JSON envelope as a native module.
 * Safe during server rendering: there is no audio device, so the call returns an error envelope.
 * This mirrors expo-audio.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function audioPlugin(method, payloadJson) {
  try {
    switch (method) {
      case 'set_is_audio_active':
        return setIsAudioActive(payloadJson)
      case 'set_audio_mode':
        return setAudioMode(payloadJson)
      case 'request_recording_permissions':
        return recordingPermission(true)
      case 'get_recording_permissions':
        return recordingPermission(false)
      case 'request_notification_permissions':
        return err('unavailable', 'Notification permission is Android only')
      case 'preload':
        return preload(payloadJson)
      case 'clear_preloaded_source':
        return clearPreloadedSource(payloadJson)
      case 'clear_all_preloaded_sources':
        return clearAllPreloaded()
      case 'get_preloaded_sources':
        return ok([...host.preloaded.keys()])
      case 'create_audio_player':
        return createPlayer(payloadJson)
      case 'create_audio_playlist':
        return createPlaylist(payloadJson)
      case 'create_audio_recorder':
        return createRecorder(payloadJson)
      case 'create_audio_stream':
        return createStream(payloadJson)
      case 'player_play':
        return playerPlay(payloadJson)
      case 'player_pause':
        return playerPause(payloadJson)
      case 'player_replace':
        return playerReplace(payloadJson)
      case 'player_seek_to':
        return playerSeek(payloadJson)
      case 'player_set_playback_rate':
        return playerRate(payloadJson)
      case 'player_remove':
        return playerRemove(payloadJson)
      case 'player_clear_lock_screen_controls':
        return clearLock(payloadJson, 'player')
      case 'player_set_active_for_lock_screen':
        return setLock(payloadJson, 'player')
      case 'player_update_lock_screen_metadata':
        return updateLock(payloadJson, 'player')
      case 'player_set_volume':
        return playerVolume(payloadJson)
      case 'player_set_muted':
        return playerMuted(payloadJson)
      case 'player_set_loop':
        return playerLoop(payloadJson)
      case 'player_set_current_time':
        return playerSeek(payloadJson)
      case 'player_set_should_correct_pitch':
        return playerPitch(payloadJson)
      case 'player_get_status':
        return playerStatus(payloadJson)
      case 'player_take_samples':
        return playerSamples(payloadJson)
      case 'playlist_add':
        return playlistAdd(payloadJson)
      case 'playlist_insert':
        return playlistInsert(payloadJson)
      case 'playlist_remove':
        return playlistRemove(payloadJson)
      case 'playlist_clear':
        return playlistClear(payloadJson)
      case 'playlist_next':
        return playlistMove(payloadJson, 1)
      case 'playlist_previous':
        return playlistMove(payloadJson, -1)
      case 'playlist_skip_to':
        return playlistSkip(payloadJson)
      case 'playlist_play':
        return playlistPlay(payloadJson)
      case 'playlist_pause':
        return playlistPause(payloadJson)
      case 'playlist_seek_to':
        return playlistSeek(payloadJson)
      case 'playlist_set_volume':
        return playlistVolume(payloadJson)
      case 'playlist_set_muted':
        return playlistMuted(payloadJson)
      case 'playlist_set_loop':
        return playlistLoop(payloadJson)
      case 'playlist_set_playback_rate':
        return playlistRate(payloadJson)
      case 'playlist_destroy':
        return playlistDestroy(payloadJson)
      case 'playlist_clear_lock_screen_controls':
        return clearLock(payloadJson, 'playlist')
      case 'playlist_set_active_for_lock_screen':
        return setLock(payloadJson, 'playlist')
      case 'playlist_update_lock_screen_metadata':
        return updateLock(payloadJson, 'playlist')
      case 'playlist_get_status':
        return playlistStatus(payloadJson)
      case 'playlist_take_events':
        return playlistEvents(payloadJson)
      case 'recorder_prepare':
        return recorderPrepare(payloadJson)
      case 'recorder_record':
        return recorderRecord(payloadJson, {})
      case 'recorder_pause':
        return recorderPause(payloadJson)
      case 'recorder_stop':
        return recorderStop(payloadJson)
      case 'recorder_get_status':
        return recorderStatus(payloadJson)
      case 'recorder_get_available_inputs':
        return recorderInputs(payloadJson)
      case 'recorder_get_current_input':
        return recorderCurrentInput(payloadJson)
      case 'recorder_set_input':
        return recorderSetInput(payloadJson)
      case 'recorder_record_for_duration':
        return recorderRecord(payloadJson, { durationKey: 'seconds' })
      case 'recorder_start_recording_at_time':
        return recorderRecord(payloadJson, { atKey: 'seconds' })
      case 'stream_start':
        return streamStart(payloadJson)
      case 'stream_stop':
        return streamStop(payloadJson)
      case 'stream_start_file_recording':
        return streamStartFile(payloadJson)
      case 'stream_stop_file_recording':
        return streamStopFile(payloadJson)
      case 'stream_get_status':
        return streamStatus(payloadJson)
      case 'stream_take_buffers':
        return streamBuffers(payloadJson)
      default:
        return err('method_not_found', `Unknown audio method '${method}'`)
    }
  } catch {
    return err('unavailable', 'Audio is not available')
  }
}

const host = {
  active: true,
  mode: {
    allows_background_recording: false,
    allows_recording: false,
    interruption_mode: 'mix_with_others',
    plays_in_silent_mode: true,
    should_play_in_background: false,
    should_route_through_earpiece: false,
  },
  preloaded: new Map(),
  players: new Map(),
  playlists: new Map(),
  recorders: new Map(),
  streams: new Map(),
  lock: null,
  seq: 0,
}

function nextId(prefix) {
  host.seq += 1
  return `${prefix}${host.seq}`
}

function setIsAudioActive(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  if (typeof payload.active !== 'boolean') return err('invalid_argument', 'active must be a boolean')
  host.active = payload.active
  if (!payload.active) {
    for (const player of host.players.values()) pauseElement(player)
    for (const list of host.playlists.values()) pauseElement(list)
  }
  return ok(null)
}

function setAudioMode(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const modes = ['mix_with_others', 'do_not_mix', 'do_not_mix_persistent', 'duck_others']
  if ('interruption_mode' in payload && !modes.includes(payload.interruption_mode)) {
    return err('invalid_argument', 'interruption_mode is not a known mode')
  }
  if ('interruption_mode_android' in payload && !modes.includes(payload.interruption_mode_android)) {
    return err('invalid_argument', 'interruption_mode_android is not a known mode')
  }
  for (const key of [
    'allows_background_recording',
    'allows_recording',
    'plays_in_silent_mode',
    'should_play_in_background',
    'should_route_through_earpiece',
  ]) {
    if (key in payload && typeof payload[key] !== 'boolean') return err('invalid_argument', `${key} must be a boolean`)
  }
  if ('interruption_mode' in payload) host.mode.interruption_mode = payload.interruption_mode
  if ('interruption_mode_android' in payload && !('interruption_mode' in payload)) {
    host.mode.interruption_mode = payload.interruption_mode_android
  }
  for (const key of [
    'allows_background_recording',
    'allows_recording',
    'plays_in_silent_mode',
    'should_play_in_background',
    'should_route_through_earpiece',
  ]) {
    if (key in payload) host.mode[key] = payload[key]
  }
  return ok(null)
}

async function recordingPermission(request) {
  const nav = readNavigator()
  if (!nav) return err('unavailable', 'This browser has no microphone')
  const devices = nav.mediaDevices
  if (!devices || typeof devices.getUserMedia !== 'function') {
    return err('unavailable', 'This browser has no microphone')
  }
  if (!request) {
    if (nav.permissions && typeof nav.permissions.query === 'function') {
      try {
        const status = await nav.permissions.query({ name: 'microphone' })
        const name = status && status.state
        if (name === 'granted') return permission('granted', true)
        if (name === 'denied') return permission('denied', false)
        return permission('undetermined', true)
      } catch {
        return permission('undetermined', true)
      }
    }
    return permission('undetermined', true)
  }
  try {
    const stream = await devices.getUserMedia({ audio: true })
    stopTracks(stream)
    return permission('granted', true)
  } catch (error) {
    if (error && error.name === 'NotAllowedError') return err('permission_denied', 'Microphone permission was denied')
    if (error && error.name === 'SecurityError') return err('not_allowed', 'Microphone capture needs a secure context')
    return err('unavailable', 'Microphone capture failed')
  }
}

function preload(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const source = readSource(payload.source, false)
  if (source.error) return err('invalid_argument', source.error)
  const duration = payload.preferred_forward_buffer_duration
  if (duration != null && (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0)) {
    return err('invalid_argument', 'preferred_forward_buffer_duration must be a non-negative number')
  }
  host.preloaded.set(source.uri, typeof duration === 'number' ? duration : 10)
  return ok(null)
}

function clearPreloadedSource(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const source = readSource(payload.source, false)
  if (source.error) return err('invalid_argument', source.error)
  host.preloaded.delete(source.uri)
  return ok(null)
}

function clearAllPreloaded() {
  host.preloaded.clear()
  return ok(null)
}

async function createPlayer(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const source = payload.source == null ? { empty: true } : readSource(payload.source, false)
  if (source.error) return err('invalid_argument', source.error)
  const options = readPlayerOptions(payload.options)
  if (options.error) return err('invalid_argument', options.error)
  const Ctor = audioConstructor()
  if (!Ctor) return err('unavailable', 'This browser has no audio element')
  const id = nextId('player')
  const audio = new Ctor()
  audio.preload = 'auto'
  if (options.crossOrigin) audio.crossOrigin = options.crossOrigin === 'use_credentials' ? 'use-credentials' : 'anonymous'
  const player = {
    id,
    kind: 'player',
    audio,
    source: source.empty ? null : source,
    volume: 1,
    muted: false,
    loop: false,
    rate: 1,
    shouldCorrectPitch: true,
    playing: false,
    didJustFinish: false,
    error: null,
    options,
    sampler: null,
  }
  wireEnded(audio, () => {
    if (player.loop) return
    player.playing = false
    player.didJustFinish = true
  })
  host.players.set(id, player)
  if (!source.empty) await assignSource(player, source, options.downloadFirst)
  return ok({ id })
}

function createPlaylist(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const options = payload.options && typeof payload.options === 'object' ? payload.options : payload
  const sources = []
  if (options.sources != null) {
    if (!Array.isArray(options.sources)) return err('invalid_argument', 'sources must be a list')
    for (const item of options.sources) {
      const source = readSource(item, false)
      if (source.error) return err('invalid_argument', source.error)
      sources.push(source)
    }
  }
  const loop = options.loop == null ? 'none' : options.loop
  if (!['none', 'single', 'all'].includes(loop)) return err('invalid_argument', 'loop must be none, single, or all')
  if (options.cross_origin != null && options.cross_origin !== 'anonymous' && options.cross_origin !== 'use_credentials') {
    return err('invalid_argument', 'cross_origin must be anonymous or use_credentials')
  }
  const Ctor = audioConstructor()
  if (!Ctor) return err('unavailable', 'This browser has no audio element')
  const id = nextId('playlist')
  const audio = new Ctor()
  if (options.cross_origin) audio.crossOrigin = options.cross_origin === 'use_credentials' ? 'use-credentials' : 'anonymous'
  const list = {
    id,
    kind: 'playlist',
    audio,
    sources,
    index: 0,
    loop,
    volume: 1,
    muted: false,
    rate: 1,
    playing: false,
    didJustFinish: false,
    error: null,
    events: [],
  }
  wireEnded(audio, () => onPlaylistEnded(list))
  host.playlists.set(id, list)
  if (sources.length > 0) applyPlaylistSource(list)
  return ok({ id })
}

function createRecorder(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const options = readRecordingOptions(payload)
  if (options.error) return err('invalid_argument', options.error)
  const id = nextId('recorder')
  host.recorders.set(id, emptyRecorder(id, options))
  return ok({ id })
}

function createStream(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const channels = payload.channels == null ? 1 : payload.channels
  const sampleRate = payload.sample_rate == null ? 48000 : payload.sample_rate
  const encoding = payload.encoding == null ? 'float32' : payload.encoding
  if (channels !== 1 && channels !== 2) return err('invalid_argument', 'channels must be 1 or 2')
  if (typeof sampleRate !== 'number' || sampleRate <= 0) return err('invalid_argument', 'sample_rate must be a positive number')
  if (encoding !== 'float32' && encoding !== 'int16') return err('invalid_argument', 'encoding must be float32 or int16')
  const id = nextId('stream')
  host.streams.set(id, {
    id,
    channels,
    sampleRate,
    encoding,
    streaming: false,
    buffers: [],
    file: null,
    pcm: [],
    startedAt: 0,
    context: null,
    mic: null,
    deliveredChannels: 0,
    deliveredRate: 0,
  })
  return ok({ id })
}

async function playerPlay(payloadJson) {
  const player = findPlayer(payloadJson)
  if (player.error) return player.error
  if (!host.active) return err('not_allowed', 'Audio is inactive')
  if (gestureBlocked()) return err('not_allowed', 'Playback needs a user gesture')
  try {
    await player.value.audio.play()
    player.value.playing = true
    player.value.didJustFinish = false
    return ok(null)
  } catch (error) {
    if (error && error.name === 'NotAllowedError') return err('not_allowed', 'Playback needs a user gesture')
    player.value.error = error && error.message ? error.message : 'Playback failed'
    return err('unavailable', player.value.error)
  }
}

function playerPause(payloadJson) {
  const player = findPlayer(payloadJson)
  if (player.error) return player.error
  pauseElement(player.value)
  return ok(null)
}

async function playerReplace(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  const source = readSource(payload.source, false)
  if (source.error) return err('invalid_argument', source.error)
  player.source = source
  player.didJustFinish = false
  player.error = null
  await assignSource(player, source, player.options.downloadFirst)
  return ok(null)
}

function playerSeek(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  const seconds = payload.seconds
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return err('invalid_argument', 'seconds must be a non-negative number')
  }
  player.audio.currentTime = seconds
  player.didJustFinish = false
  return ok(null)
}

function playerRate(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  const rate = readRate(payload.rate)
  if (rate == null) return err('invalid_argument', 'rate must be a non-negative number')
  const quality = payload.pitch_correction_quality
  if (quality != null && quality !== 'low' && quality !== 'medium' && quality !== 'high') {
    return err('invalid_argument', 'pitch_correction_quality must be low, medium, or high')
  }
  player.rate = rate
  try {
    player.audio.playbackRate = rate
  } catch {
    return err('invalid_argument', 'This browser rejected the playback rate')
  }
  return ok(null)
}

function playerRemove(payloadJson) {
  const player = findPlayer(payloadJson)
  if (player.error) return player.error
  pauseElement(player.value)
  if (host.lock && host.lock.kind === 'player' && host.lock.id === player.value.id) clearMediaSession()
  host.players.delete(player.value.id)
  return ok(null)
}

function playerVolume(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  const volume = readVolume(payload.volume)
  if (volume == null) return err('invalid_argument', 'volume must be from 0.0 to 1.0')
  player.volume = volume
  player.audio.volume = volume
  return ok(null)
}

function playerMuted(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  if (typeof payload.muted !== 'boolean') return err('invalid_argument', 'muted must be a boolean')
  player.muted = payload.muted
  player.audio.muted = payload.muted
  return ok(null)
}

function playerLoop(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  if (typeof payload.loop !== 'boolean') return err('invalid_argument', 'loop must be a boolean')
  player.loop = payload.loop
  player.audio.loop = payload.loop
  return ok(null)
}

function playerPitch(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const player = host.players.get(payload.id)
  if (!player) return missing(payload.id, 'player')
  if (typeof payload.should_correct_pitch !== 'boolean') {
    return err('invalid_argument', 'should_correct_pitch must be a boolean')
  }
  player.shouldCorrectPitch = payload.should_correct_pitch
  return ok(null)
}

function playerStatus(payloadJson) {
  const player = findPlayer(payloadJson)
  if (player.error) return player.error
  const value = player.value
  const audio = value.audio
  const duration = numberOrZero(audio.duration)
  const finished = value.didJustFinish
  value.didJustFinish = false
  const playing = value.playing && audio.paused !== true
  value.playing = playing
  return ok({
    id: value.id,
    current_time: numberOrZero(audio.currentTime),
    duration: Number.isFinite(duration) ? duration : 0,
    playing,
    loop: value.loop,
    mute: value.muted,
    playback_rate: value.rate,
    should_correct_pitch: value.shouldCorrectPitch,
    is_loaded: (audio.readyState ?? 0) >= 1 || value.source == null,
    is_buffering: audio.networkState === 2,
    is_live: audio.duration === Infinity,
    current_offset_from_live: null,
    did_just_finish: finished,
    error: value.error,
    playback_state: playing ? 'playing' : value.error ? 'error' : 'ready',
    time_control_status: playing ? 'playing' : audio.networkState === 2 ? 'waiting' : 'paused',
    reason_for_waiting_to_play: audio.networkState === 2 ? 'buffering' : '',
    media_services_did_reset: false,
  })
}

function playerSamples(payloadJson) {
  const player = findPlayer(payloadJson)
  if (player.error) return player.error
  const captured = captureSample(player.value)
  if (!captured) return err('unavailable', 'This browser cannot sample audio')
  return ok([captured])
}

function playlistAdd(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  const source = readSource(payload.source, false)
  if (source.error) return err('invalid_argument', source.error)
  list.sources.push(source)
  if (list.sources.length === 1) applyPlaylistSource(list)
  return ok(null)
}

function playlistInsert(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  const source = readSource(payload.source, false)
  if (source.error) return err('invalid_argument', source.error)
  if (typeof payload.index !== 'number' || !Number.isInteger(payload.index) || payload.index < 0 || payload.index > list.sources.length) {
    return err('invalid_argument', 'index is outside the playlist')
  }
  list.sources.splice(payload.index, 0, source)
  if (payload.index === list.index) applyPlaylistSource(list)
  return ok(null)
}

function playlistRemove(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  if (typeof payload.index !== 'number' || !Number.isInteger(payload.index) || payload.index < 0 || payload.index >= list.sources.length) {
    return err('invalid_argument', 'index is outside the playlist')
  }
  list.sources.splice(payload.index, 1)
  if (list.index >= list.sources.length) list.index = Math.max(0, list.sources.length - 1)
  applyPlaylistSource(list)
  return ok(null)
}

function playlistClear(payloadJson) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  list.value.sources = []
  list.value.index = 0
  list.value.playing = false
  if (list.value.audio) list.value.audio.removeAttribute?.('src')
  return ok(null)
}

function playlistMove(payloadJson, direction) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  const value = list.value
  if (value.sources.length === 0) return ok(null)
  const previous = value.index
  let next = value.index + direction
  if (next < 0 || next >= value.sources.length) {
    if (value.loop !== 'all') return ok(null)
    next = next < 0 ? value.sources.length - 1 : 0
  }
  if (next === previous) return ok(null)
  value.index = next
  value.events.push({ current_index: next, previous_index: previous })
  value.didJustFinish = false
  applyPlaylistSource(value)
  if (value.playing) value.audio.play?.()
  return ok(null)
}

function playlistSkip(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  if (typeof payload.index !== 'number' || !Number.isInteger(payload.index) || payload.index < 0 || payload.index >= list.sources.length) {
    return err('invalid_argument', 'index is outside the playlist')
  }
  const previous = list.index
  list.index = payload.index
  if (previous !== list.index) list.events.push({ current_index: list.index, previous_index: previous })
  applyPlaylistSource(list)
  if (list.playing) list.audio.play?.()
  return ok(null)
}

async function playlistPlay(payloadJson) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  if (!host.active) return err('not_allowed', 'Audio is inactive')
  if (list.value.sources.length === 0) return err('unavailable', 'The playlist has no tracks')
  if (gestureBlocked()) return err('not_allowed', 'Playback needs a user gesture')
  try {
    await list.value.audio.play()
    list.value.playing = true
    list.value.didJustFinish = false
    return ok(null)
  } catch (error) {
    if (error && error.name === 'NotAllowedError') return err('not_allowed', 'Playback needs a user gesture')
    return err('unavailable', 'Playback failed')
  }
}

function playlistPause(payloadJson) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  pauseElement(list.value)
  return ok(null)
}

function playlistSeek(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  if (typeof payload.seconds !== 'number' || !Number.isFinite(payload.seconds) || payload.seconds < 0) {
    return err('invalid_argument', 'seconds must be a non-negative number')
  }
  list.audio.currentTime = payload.seconds
  return ok(null)
}

function playlistVolume(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  const volume = readVolume(payload.volume)
  if (volume == null) return err('invalid_argument', 'volume must be from 0.0 to 1.0')
  list.volume = volume
  list.audio.volume = volume
  return ok(null)
}

function playlistMuted(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  if (typeof payload.muted !== 'boolean') return err('invalid_argument', 'muted must be a boolean')
  list.muted = payload.muted
  list.audio.muted = payload.muted
  return ok(null)
}

function playlistLoop(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  if (!['none', 'single', 'all'].includes(payload.loop)) return err('invalid_argument', 'loop must be none, single, or all')
  list.loop = payload.loop
  return ok(null)
}

function playlistRate(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const list = host.playlists.get(payload.id)
  if (!list) return missing(payload.id, 'playlist')
  const rate = readRate(payload.rate)
  if (rate == null) return err('invalid_argument', 'rate must be a non-negative number')
  list.rate = rate
  try {
    list.audio.playbackRate = rate
  } catch {
    return err('invalid_argument', 'This browser rejected the playback rate')
  }
  return ok(null)
}

function playlistDestroy(payloadJson) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  pauseElement(list.value)
  if (host.lock && host.lock.kind === 'playlist' && host.lock.id === list.value.id) clearMediaSession()
  host.playlists.delete(list.value.id)
  return ok(null)
}

function playlistStatus(payloadJson) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  const value = list.value
  const audio = value.audio
  const finished = value.didJustFinish
  value.didJustFinish = false
  const playing = value.playing && audio.paused !== true
  value.playing = playing
  return ok({
    id: value.id,
    current_index: value.sources.length === 0 ? 0 : value.index,
    current_time: numberOrZero(audio.currentTime),
    duration: numberOrZero(audio.duration),
    playing,
    loop: value.loop,
    muted: value.muted,
    playback_rate: value.rate,
    volume: value.volume,
    is_loaded: value.sources.length === 0 || (audio.readyState ?? 0) >= 1,
    is_buffering: audio.networkState === 2,
    did_just_finish: finished,
    track_count: value.sources.length,
  })
}

function playlistEvents(payloadJson) {
  const list = findPlaylist(payloadJson)
  if (list.error) return list.error
  const events = list.value.events
  list.value.events = []
  return ok(events)
}

function recorderPrepare(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const recorder = host.recorders.get(payload.id)
  if (!recorder) return missing(payload.id, 'recorder')
  const { id, ...rest } = payload
  const options = readRecordingOptions({ ...recorder.options, ...rest })
  if (options.error) return err('invalid_argument', options.error)
  if (typeof MediaRecorderCtor() !== 'function') return err('unavailable', 'This browser has no MediaRecorder')
  recorder.options = options
  recorder.prepared = true
  recorder.recording = false
  recorder.paused = false
  recorder.url = null
  recorder.accumulated = 0
  recorder.chunks = []
  return ok(null)
}

async function recorderRecord(payloadJson, mapping) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const recorder = host.recorders.get(payload.id)
  if (!recorder) return missing(payload.id, 'recorder')
  if (!recorder.prepared) return err('not_prepared', 'The recorder has not been prepared')
  if (recorder.recording && !recorder.paused) return err('already_recording', 'The recorder is already recording')
  const atTime = mapping.atKey ? payload[mapping.atKey] : payload.at_time
  const forDuration = mapping.durationKey ? payload[mapping.durationKey] : payload.for_duration
  if (atTime != null && (typeof atTime !== 'number' || atTime < 0)) return err('invalid_argument', 'at_time must be a non-negative number')
  if (forDuration != null && (typeof forDuration !== 'number' || forDuration <= 0)) {
    return err('invalid_argument', 'for_duration must be a positive number')
  }
  if (forDuration != null) recorder.forDuration = forDuration
  if (recorder.paused && recorder.mediaRecorder) {
    recorder.mediaRecorder.resume?.()
    recorder.paused = false
    recorder.recording = true
    recorder.startedAt = Date.now()
    armDuration(recorder)
    return ok(null)
  }
  const failure = await beginRecording(recorder)
  if (failure) return failure
  armDuration(recorder)
  return ok(null)
}

function recorderPause(payloadJson) {
  const recorder = findRecorder(payloadJson)
  if (recorder.error) return recorder.error
  const value = recorder.value
  if (!value.recording || value.paused) return err('not_allowed', 'The recorder is not recording')
  value.accumulated += Date.now() - value.startedAt
  value.paused = true
  value.mediaRecorder?.pause?.()
  if (value.timer) clearTimeout(value.timer)
  return ok(null)
}

async function recorderStop(payloadJson) {
  const recorder = findRecorder(payloadJson)
  if (recorder.error) return recorder.error
  const value = recorder.value
  if (!value.prepared) return err('not_prepared', 'The recorder has not been prepared')
  if (!value.recording && !value.paused && !value.mediaRecorder) return err('not_allowed', 'The recorder is not recording')
  await finishRecording(value)
  return ok(null)
}

function recorderStatus(payloadJson) {
  const recorder = findRecorder(payloadJson)
  if (recorder.error) return recorder.error
  const value = recorder.value
  enforceDuration(value)
  let duration = value.accumulated
  if (value.recording && !value.paused) duration += Date.now() - value.startedAt
  const fileSize = value.chunks.reduce((sum, chunk) => sum + (chunk.size || 0), 0)
  return ok({
    can_record: value.prepared && !value.recording,
    duration_millis: duration,
    file_size: fileSize,
    is_recording: value.recording && !value.paused,
    media_services_did_reset: false,
    metering: value.options.is_metering_enabled ? value.metering : null,
    url: value.url,
  })
}

async function recorderInputs(payloadJson) {
  const recorder = findRecorder(payloadJson)
  if (recorder.error) return recorder.error
  if (!recorder.value.prepared) return err('not_prepared', 'The recorder has not been prepared')
  return ok(await listInputs())
}

async function recorderCurrentInput(payloadJson) {
  const recorder = findRecorder(payloadJson)
  if (recorder.error) return recorder.error
  if (!recorder.value.prepared) return err('not_prepared', 'The recorder has not been prepared')
  const inputs = await listInputs()
  return ok(inputs.find((item) => item.uid === recorder.value.inputUid) || inputs[0])
}

async function recorderSetInput(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const recorder = host.recorders.get(payload.id)
  if (!recorder) return missing(payload.id, 'recorder')
  if (!recorder.prepared) return err('not_prepared', 'The recorder has not been prepared')
  if (typeof payload.input_uid !== 'string' || !payload.input_uid) return err('invalid_argument', 'input_uid must be a string')
  const inputs = await listInputs()
  if (!inputs.some((item) => item.uid === payload.input_uid)) return err('invalid_argument', 'input_uid is not an available input')
  recorder.inputUid = payload.input_uid
  return ok(null)
}

async function streamStart(payloadJson) {
  const stream = findStream(payloadJson)
  if (stream.error) return stream.error
  if (stream.value.streaming) return ok(null)
  const nav = readNavigator()
  const devices = nav && nav.mediaDevices
  if (!devices || typeof devices.getUserMedia !== 'function') return err('unavailable', 'This browser has no microphone')
  let mic
  try {
    mic = await devices.getUserMedia({ audio: true })
  } catch (error) {
    if (error && error.name === 'NotAllowedError') return err('permission_denied', 'Microphone permission was denied')
    if (error && error.name === 'SecurityError') return err('not_allowed', 'Microphone capture needs a secure context')
    return err('unavailable', 'Microphone capture failed')
  }
  const Root = typeof globalThis.window === 'object' && globalThis.window ? globalThis.window : globalThis
  const AC = Root.AudioContext || Root.webkitAudioContext
  if (typeof AC !== 'function') {
    stopTracks(mic)
    return err('unavailable', 'This browser cannot capture PCM audio')
  }
  const context = new AC({ sampleRate: stream.value.sampleRate })
  const source = context.createMediaStreamSource(mic)
  if (typeof context.createScriptProcessor !== 'function') {
    stopTracks(mic)
    await context.close?.()
    return err('unavailable', 'This browser cannot capture PCM audio')
  }
  const processor = context.createScriptProcessor(4096, stream.value.channels, stream.value.channels)
  processor.onaudioprocess = (event) => pushStreamBuffer(stream.value, event.inputBuffer)
  source.connect(processor)
  processor.connect(context.destination)
  stream.value.streaming = true
  stream.value.mic = mic
  stream.value.context = context
  stream.value.startedAt = Date.now()
  stream.value.deliveredChannels = stream.value.channels
  stream.value.deliveredRate = context.sampleRate || stream.value.sampleRate
  return ok(null)
}

async function streamStop(payloadJson) {
  const stream = findStream(payloadJson)
  if (stream.error) return stream.error
  if (stream.value.file) await closeStreamFile(stream.value)
  await releaseStream(stream.value)
  return ok(null)
}

function streamStartFile(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const stream = host.streams.get(payload.id)
  if (!stream) return missing(payload.id, 'stream')
  if (!stream.streaming) return err('not_allowed', 'The stream is not capturing')
  if (stream.file) return err('not_allowed', 'A file recording is already in progress')
  const format = payload.format == null ? 'wav' : payload.format
  if (format !== 'wav' && format !== 'pcm') return err('invalid_argument', 'format must be wav or pcm')
  if (payload.directory != null && payload.directory !== 'cache' && payload.directory !== 'document') {
    return err('invalid_argument', 'directory must be cache or document')
  }
  const uri = typeof payload.uri === 'string' && payload.uri ? payload.uri : blobUrl(new Uint8Array(), format === 'wav' ? 'audio/wav' : 'application/octet-stream')
  stream.file = { uri, format, bytes: [], startedAt: Date.now() }
  return ok({ uri })
}

async function streamStopFile(payloadJson) {
  const stream = findStream(payloadJson)
  if (stream.error) return stream.error
  if (!stream.value.file) return err('not_allowed', 'No file recording is in progress')
  return ok(await closeStreamFile(stream.value))
}

function streamStatus(payloadJson) {
  const stream = findStream(payloadJson)
  if (stream.error) return stream.error
  return ok({
    is_streaming: stream.value.streaming,
    channels: stream.value.streaming ? stream.value.deliveredChannels : 0,
    sample_rate: stream.value.streaming ? stream.value.deliveredRate : 0,
  })
}

function streamBuffers(payloadJson) {
  const stream = findStream(payloadJson)
  if (stream.error) return stream.error
  const buffers = stream.value.buffers
  stream.value.buffers = []
  return ok(buffers)
}

function setLock(payloadJson, kind) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const target = kind === 'player' ? host.players.get(payload.id) : host.playlists.get(payload.id)
  if (!target) return missing(payload.id, kind)
  if (typeof payload.active !== 'boolean') return err('invalid_argument', 'active must be a boolean')
  if (payload.active && !exclusiveMode()) {
    return err('not_allowed', 'Lock screen controls need interruption_mode do_not_mix or do_not_mix_persistent')
  }
  const session = mediaSession()
  if (!session) return err('unavailable', 'This browser has no media session')
  if (!payload.active) {
    if (host.lock && host.lock.kind === kind && host.lock.id === payload.id) clearMediaSession()
    return ok(null)
  }
  host.lock = { kind, id: payload.id, metadata: payload.metadata || {}, options: payload.options || {} }
  applyMediaSession(host.lock)
  return ok(null)
}

function updateLock(payloadJson, kind) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const target = kind === 'player' ? host.players.get(payload.id) : host.playlists.get(payload.id)
  if (!target) return missing(payload.id, kind)
  if (!payload.metadata || typeof payload.metadata !== 'object') return err('invalid_argument', 'metadata must be an object')
  if (!host.lock || host.lock.kind !== kind || host.lock.id !== payload.id) return ok(null)
  host.lock.metadata = payload.metadata
  if (!mediaSession()) return err('unavailable', 'This browser has no media session')
  applyMediaSession(host.lock)
  return ok(null)
}

function clearLock(payloadJson, kind) {
  const payload = parse(payloadJson)
  if (!payload) return badPayload()
  const target = kind === 'player' ? host.players.get(payload.id) : host.playlists.get(payload.id)
  if (!target) return missing(payload.id, kind)
  if (host.lock && host.lock.kind === kind && host.lock.id === payload.id) {
    if (!mediaSession()) return err('unavailable', 'This browser has no media session')
    clearMediaSession()
  }
  return ok(null)
}

function applyMediaSession(lock) {
  const session = mediaSession()
  if (!session) return
  const metadata = lock.metadata || {}
  const Media = typeof globalThis.MediaMetadata === 'function' ? globalThis.MediaMetadata : null
  if (Media) {
    session.metadata = new Media({
      title: metadata.title || '',
      artist: metadata.artist || '',
      album: metadata.album_title || '',
      artwork: metadata.artwork_url ? [{ src: metadata.artwork_url }] : [],
    })
  }
  if (typeof session.setPositionState === 'function' && !lock.options?.is_live_stream) {
    try {
      session.setPositionState({})
    } catch {
      /* browsers reject an empty position state until duration is known */
    }
  }
}

function clearMediaSession() {
  host.lock = null
  const session = mediaSession()
  if (session) session.metadata = null
}

function exclusiveMode() {
  return host.mode.interruption_mode === 'do_not_mix' || host.mode.interruption_mode === 'do_not_mix_persistent'
}

async function assignSource(player, source, downloadFirst) {
  const headers = source.headers || {}
  const hasHeaders = Object.keys(headers).length > 0
  try {
    if ((downloadFirst || hasHeaders) && typeof fetch === 'function') {
      const response = await fetch(source.uri, { headers })
      if (!response.ok) throw new Error(`Audio download failed (${response.status})`)
      const blob = await response.blob()
      player.audio.src = blobUrl(blob, blob.type || 'audio/mpeg')
    } else {
      player.audio.src = source.uri
    }
    player.audio.load?.()
    if (host.preloaded.has(source.uri)) {
      /* Web keeps preloaded sources until clear_preloaded_source. */
    }
  } catch (error) {
    player.error = error && error.message ? error.message : 'Audio failed to load'
  }
}

function applyPlaylistSource(list) {
  const source = list.sources[list.index]
  if (!source) return
  list.audio.src = source.uri
  list.audio.load?.()
}

function onPlaylistEnded(list) {
  if (list.loop === 'single') {
    list.audio.currentTime = 0
    if (list.playing) list.audio.play?.()
    return
  }
  const previous = list.index
  if (list.index + 1 < list.sources.length) {
    list.index += 1
    list.events.push({ current_index: list.index, previous_index: previous })
    applyPlaylistSource(list)
    if (list.playing) list.audio.play?.()
    return
  }
  if (list.loop === 'all' && list.sources.length > 0) {
    list.index = 0
    list.events.push({ current_index: 0, previous_index: previous })
    applyPlaylistSource(list)
    if (list.playing) list.audio.play?.()
    return
  }
  list.playing = false
  list.didJustFinish = true
}

function pauseElement(item) {
  item.playing = false
  item.audio?.pause?.()
}

function wireEnded(audio, handler) {
  if (typeof audio.addEventListener === 'function') audio.addEventListener('ended', handler)
  else audio.onended = handler
}

function captureSample(player) {
  if (!player.sampler) {
    const Root = typeof globalThis.window === 'object' && globalThis.window ? globalThis.window : globalThis
    const AC = Root.AudioContext || Root.webkitAudioContext
    if (typeof AC !== 'function' || typeof player.audio === 'undefined') return null
    try {
      const context = new AC()
      const source = context.createMediaElementSource(player.audio)
      const analyser = context.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      analyser.connect(context.destination)
      player.sampler = { analyser }
    } catch {
      return null
    }
  }
  const analyser = player.sampler.analyser
  if (!analyser || typeof analyser.getFloatTimeDomainData !== 'function') return null
  const frames = new Float32Array(analyser.fftSize || 256)
  analyser.getFloatTimeDomainData(frames)
  return {
    timestamp: numberOrZero(player.audio.currentTime),
    channels: [{ frames: Array.from(frames) }],
  }
}

function emptyRecorder(id, options) {
  return {
    id,
    options,
    prepared: false,
    recording: false,
    paused: false,
    url: null,
    accumulated: 0,
    startedAt: 0,
    chunks: [],
    mediaRecorder: null,
    stream: null,
    inputUid: 'default',
    metering: null,
    forDuration: null,
    timer: null,
  }
}

function readRecordingOptions(payload) {
  if (badName(payload.file_name) || badName(payload.android?.file_name)) {
    return { error: 'file_name cannot contain a path' }
  }
  if (payload.directory != null && payload.directory !== 'cache' && payload.directory !== 'document') {
    return { error: 'directory must be cache or document' }
  }
  return {
    extension: payload.extension || '.m4a',
    sample_rate: payload.sample_rate ?? null,
    number_of_channels: payload.number_of_channels ?? null,
    bit_rate: payload.bit_rate ?? null,
    is_metering_enabled: payload.is_metering_enabled === true,
    file_name: payload.file_name || null,
    directory: payload.directory || 'cache',
    web: payload.web || {},
    android: payload.android || {},
    ios: payload.ios || {},
  }
}

async function beginRecording(recorder) {
  const nav = readNavigator()
  const devices = nav && nav.mediaDevices
  if (!devices || typeof devices.getUserMedia !== 'function') return err('unavailable', 'This browser has no microphone')
  let stream
  try {
    const audio = recorder.inputUid && recorder.inputUid !== 'default' ? { deviceId: { exact: recorder.inputUid } } : true
    stream = await devices.getUserMedia({ audio })
  } catch (error) {
    if (error && error.name === 'NotAllowedError') return err('permission_denied', 'Microphone permission was denied')
    if (error && error.name === 'SecurityError') return err('not_allowed', 'Microphone capture needs a secure context')
    return err('unavailable', 'Microphone capture failed')
  }
  const Ctor = MediaRecorderCtor()
  if (typeof Ctor !== 'function') {
    stopTracks(stream)
    return err('unavailable', 'This browser has no MediaRecorder')
  }
  const web = recorder.options.web || {}
  const settings = {}
  if (web.mime_type) settings.mimeType = web.mime_type
  if (web.bits_per_second || recorder.options.bit_rate) settings.bitsPerSecond = web.bits_per_second || recorder.options.bit_rate
  let media
  try {
    media = new Ctor(stream, settings)
  } catch {
    stopTracks(stream)
    return err('unavailable', 'MediaRecorder rejected the recording options')
  }
  recorder.chunks = []
  media.ondataavailable = (event) => {
    if (event && event.data && event.data.size) recorder.chunks.push(event.data)
  }
  try {
    media.start()
  } catch {
    stopTracks(stream)
    return err('unavailable', 'MediaRecorder failed to start')
  }
  recorder.mediaRecorder = media
  recorder.stream = stream
  recorder.recording = true
  recorder.paused = false
  recorder.startedAt = Date.now()
  return null
}

function armDuration(recorder) {
  if (recorder.timer) clearTimeout(recorder.timer)
  if (recorder.forDuration == null) return
  const elapsed = recorder.accumulated / 1000
  const remaining = recorder.forDuration - elapsed
  if (remaining <= 0) {
    finishRecording(recorder)
    return
  }
  recorder.timer = setTimeout(() => {
    finishRecording(recorder)
  }, remaining * 1000)
}

function enforceDuration(recorder) {
  if (recorder.forDuration == null || !recorder.recording || recorder.paused) return
  const elapsed = (recorder.accumulated + (Date.now() - recorder.startedAt)) / 1000
  if (elapsed >= recorder.forDuration) finishRecording(recorder)
}

async function finishRecording(recorder) {
  if (recorder.timer) clearTimeout(recorder.timer)
  recorder.timer = null
  if (recorder.recording && !recorder.paused) recorder.accumulated += Date.now() - recorder.startedAt
  recorder.recording = false
  recorder.paused = false
  const media = recorder.mediaRecorder
  if (media && media.state !== 'inactive') {
    await new Promise((resolve) => {
      media.onstop = () => resolve()
      try {
        media.stop()
      } catch {
        resolve()
      }
    })
  }
  stopTracks(recorder.stream)
  recorder.stream = null
  const type = recorder.options.web?.mime_type || 'audio/webm'
  const blob = typeof Blob === 'function' ? new Blob(recorder.chunks, { type }) : null
  recorder.url = blob ? blobUrl(blob, type) : blobUrl(new Uint8Array(), type)
}

async function listInputs() {
  const nav = readNavigator()
  const devices = nav && nav.mediaDevices
  if (!devices || typeof devices.enumerateDevices !== 'function') {
    return [{ name: 'Default', type: 'microphone', uid: 'default' }]
  }
  try {
    const found = await devices.enumerateDevices()
    const inputs = found
      .filter((item) => item.kind === 'audioinput')
      .map((item) => ({ name: item.label || 'Microphone', type: 'microphone', uid: item.deviceId || 'default' }))
    return inputs.length > 0 ? inputs : [{ name: 'Default', type: 'microphone', uid: 'default' }]
  } catch {
    return [{ name: 'Default', type: 'microphone', uid: 'default' }]
  }
}

function pushStreamBuffer(stream, input) {
  if (!input || typeof input.getChannelData !== 'function') return
  const channels = input.numberOfChannels || stream.channels
  const frames = input.length || 0
  if (!frames) return
  const interleaved = new Float32Array(frames * channels)
  for (let channel = 0; channel < channels; channel += 1) {
    const data = input.getChannelData(channel)
    for (let index = 0; index < frames; index += 1) interleaved[index * channels + channel] = data[index]
  }
  const bytes = stream.encoding === 'int16' ? floatToInt16(interleaved) : new Uint8Array(interleaved.buffer.slice(0))
  const payload = {
    channels,
    data: bytesToBase64(bytes),
    sample_rate: stream.deliveredRate || stream.sampleRate,
    timestamp: stream.startedAt ? (Date.now() - stream.startedAt) / 1000 : 0,
  }
  stream.buffers.push(payload)
  if (stream.buffers.length > 32) stream.buffers.shift()
  if (stream.file) stream.file.bytes.push(bytes)
}

async function closeStreamFile(stream) {
  const file = stream.file
  stream.file = null
  const parts = file.bytes
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  let body
  if (file.format === 'wav') {
    const header = wavHeader(size, stream.deliveredChannels || stream.channels, stream.deliveredRate || stream.sampleRate, stream.encoding)
    body = concatBytes([header, ...parts])
  } else {
    body = concatBytes(parts)
  }
  const uri = file.uri.startsWith('blob:') ? blobUrl(body, file.format === 'wav' ? 'audio/wav' : 'application/octet-stream') : file.uri
  const duration = (stream.deliveredRate || stream.sampleRate) > 0
    ? size / ((stream.encoding === 'int16' ? 2 : 4) * (stream.deliveredChannels || stream.channels) * (stream.deliveredRate || stream.sampleRate))
    : 0
  return {
    uri,
    channels: stream.deliveredChannels || stream.channels,
    duration,
    encoding: stream.encoding,
    sample_rate: stream.deliveredRate || stream.sampleRate,
    size: body.length,
  }
}

async function releaseStream(stream) {
  stream.streaming = false
  stopTracks(stream.mic)
  stream.mic = null
  await stream.context?.close?.()
  stream.context = null
}

function wavHeader(dataSize, channels, sampleRate, encoding) {
  const bytesPerSample = encoding === 'int16' ? 2 : 4
  const header = new ArrayBuffer(44)
  const view = new DataView(header)
  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, encoding === 'int16' ? 1 : 3, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channels * bytesPerSample, true)
  view.setUint16(32, channels * bytesPerSample, true)
  view.setUint16(34, bytesPerSample * 8, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)
  return new Uint8Array(header)
}

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index))
}

function floatToInt16(samples) {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(index * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
  }
  return bytes
}

function concatBytes(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function readPlayerOptions(raw) {
  const options = raw && typeof raw === 'object' ? raw : {}
  if (options.cross_origin != null && options.cross_origin !== 'anonymous' && options.cross_origin !== 'use_credentials') {
    return { error: 'cross_origin must be anonymous or use_credentials' }
  }
  return {
    crossOrigin: options.cross_origin || null,
    downloadFirst: options.download_first === true,
    keepAudioSessionActive: options.keep_audio_session_active === true,
    error: null,
  }
}

function readSource(value, allowEmpty) {
  if (value == null) {
    if (allowEmpty) return { empty: true }
    return { error: 'audio source needs a uri' }
  }
  if (typeof value === 'number') return { error: 'audio source needs a uri' }
  if (typeof value === 'string') {
    if (!value) return { error: 'audio source needs a uri' }
    return { uri: value, headers: {}, name: null }
  }
  if (typeof value === 'object') {
    if (typeof value.uri !== 'string' || !value.uri) return { error: 'audio source needs a uri' }
    const headers = value.headers && typeof value.headers === 'object' ? value.headers : {}
    return { uri: value.uri, headers, name: typeof value.name === 'string' ? value.name : null }
  }
  return { error: 'audio source needs a uri' }
}

function readVolume(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return null
  return value
}

function readRate(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return value
}

function badName(name) {
  return typeof name === 'string' && (name.includes('/') || name.includes('\\') || name.includes('..'))
}

function findPlayer(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return { error: badPayload() }
  if (typeof payload.id !== 'string' || !payload.id) return { error: err('invalid_argument', 'id must be a string') }
  const value = host.players.get(payload.id)
  if (!value) return { error: missing(payload.id, 'player') }
  return { value }
}

function findPlaylist(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return { error: badPayload() }
  if (typeof payload.id !== 'string' || !payload.id) return { error: err('invalid_argument', 'id must be a string') }
  const value = host.playlists.get(payload.id)
  if (!value) return { error: missing(payload.id, 'playlist') }
  return { value }
}

function findRecorder(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return { error: badPayload() }
  if (typeof payload.id !== 'string' || !payload.id) return { error: err('invalid_argument', 'id must be a string') }
  const value = host.recorders.get(payload.id)
  if (!value) return { error: missing(payload.id, 'recorder') }
  return { value }
}

function findStream(payloadJson) {
  const payload = parse(payloadJson)
  if (!payload) return { error: badPayload() }
  if (typeof payload.id !== 'string' || !payload.id) return { error: err('invalid_argument', 'id must be a string') }
  const value = host.streams.get(payload.id)
  if (!value) return { error: missing(payload.id, 'stream') }
  return { value }
}

function missing(id, kind) {
  if (typeof id !== 'string' || !id) return err('invalid_argument', 'id must be a string')
  return err('not_found', `Unknown ${kind} '${id}'`)
}

function gestureBlocked() {
  const activation = readNavigator()?.userActivation
  if (!activation) return false
  return activation.isActive === false && activation.hasBeenActive === false
}

function audioConstructor() {
  const root = typeof globalThis.window === 'object' && globalThis.window ? globalThis.window : null
  if (!root) return null
  if (typeof root.Audio === 'function') return root.Audio
  if (typeof globalThis.Audio === 'function') return globalThis.Audio
  return null
}

function MediaRecorderCtor() {
  const root = typeof globalThis.window === 'object' && globalThis.window ? globalThis.window : globalThis
  if (typeof root.MediaRecorder === 'function') return root.MediaRecorder
  if (typeof globalThis.MediaRecorder === 'function') return globalThis.MediaRecorder
  return null
}

function mediaSession() {
  const nav = readNavigator()
  return nav && nav.mediaSession ? nav.mediaSession : null
}

function readNavigator() {
  if (typeof globalThis.navigator === 'undefined' || globalThis.navigator == null) return null
  return globalThis.navigator
}

function stopTracks(stream) {
  stream?.getTracks?.().forEach((track) => track.stop())
}

function numberOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function blobUrl(data, type) {
  if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const blob = data instanceof Blob ? data : new Blob([data], { type })
    return URL.createObjectURL(blob)
  }
  return `blob:audio/${nextId('blob')}`
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function permission(status, canAskAgain) {
  return ok({ granted: status === 'granted', status, can_ask_again: canAskAgain, expires: 'never' })
}

function parse(payloadJson) {
  if (payloadJson == null || payloadJson === '') return {}
  try {
    const value = JSON.parse(payloadJson)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    return value
  } catch {
    return null
  }
}

function badPayload() {
  return err('invalid_argument', 'audio payload is not JSON')
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
