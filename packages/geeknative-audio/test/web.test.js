import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { audioPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await audioPlugin('paste', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /paste/)
  })

  test('a call during server rendering returns an envelope', async () => {
    await withHost(() => {
      setNavigator(undefined)
      delete globalThis.window
    }, async () => {
      const body = JSON.parse(await audioPlugin('create_audio_player', '{"options":{}}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'unavailable')
      const permissions = JSON.parse(await audioPlugin('get_recording_permissions', '{}'))
      assert.equal(permissions.ok, false)
      assert.equal(permissions.code, 'unavailable')
    })
  })

  test('notification permission is unavailable', async () => {
    const body = JSON.parse(await audioPlugin('request_notification_permissions', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'unavailable')
  })

  test('a source without a uri is rejected', async () => {
    await withAudio(async () => {
      const asset = JSON.parse(await audioPlugin('create_audio_player', '{"source":{"asset_id":4},"options":{}}'))
      assert.equal(asset.code, 'invalid_argument')
      const number = JSON.parse(await audioPlugin('create_audio_player', '{"source":4,"options":{}}'))
      assert.equal(number.code, 'invalid_argument')
    })
  })

  test('create, play, and status round trip', async () => {
    await withAudio(async () => {
      const created = JSON.parse(await audioPlugin('create_audio_player', '{"source":"https://example.com/a.mp3","options":{}}'))
      assert.equal(created.ok, true)
      assert.equal(typeof created.data.id, 'string')
      const id = created.data.id
      const played = JSON.parse(await audioPlugin('player_play', JSON.stringify({ id })))
      assert.equal(played.ok, true)
      assert.equal(played.data, null)
      const status = JSON.parse(await audioPlugin('player_get_status', JSON.stringify({ id })))
      assert.equal(status.data.playing, true)
      assert.equal(status.data.mute, false)
      assert.equal(status.data.id, id)
      const volume = JSON.parse(await audioPlugin('player_set_volume', JSON.stringify({ id, volume: 2 })))
      assert.equal(volume.code, 'invalid_argument')
    })
  })

  test('lock screen without do_not_mix is not allowed', async () => {
    await withAudio(async () => {
      await audioPlugin('set_audio_mode', '{"interruption_mode":"mix_with_others"}')
      const created = JSON.parse(await audioPlugin('create_audio_player', '{"options":{}}'))
      const body = JSON.parse(await audioPlugin('player_set_active_for_lock_screen', JSON.stringify({
        id: created.data.id,
        active: true,
        metadata: { title: 'Track' },
      })))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'not_allowed')
    })
  })

  test('preload stays until it is cleared', async () => {
    await withAudio(async () => {
      assert.equal(JSON.parse(await audioPlugin('preload', '{"source":"https://example.com/cached.mp3"}')).ok, true)
      const created = JSON.parse(await audioPlugin('create_audio_player', '{"source":"https://example.com/cached.mp3","options":{}}'))
      assert.equal(created.ok, true)
      const list = JSON.parse(await audioPlugin('get_preloaded_sources', '{}'))
      assert.ok(list.data.includes('https://example.com/cached.mp3'))
      await audioPlugin('clear_preloaded_source', '{"source":"https://example.com/cached.mp3"}')
    })
  })

  test('recording before prepare is not_prepared', async () => {
    const created = JSON.parse(await audioPlugin('create_audio_recorder', '{}'))
    assert.equal(created.ok, true)
    const body = JSON.parse(await audioPlugin('recorder_record', JSON.stringify({ id: created.data.id })))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'not_prepared')
  })

  test('a denied microphone is permission_denied', async () => {
    await withHost(() => {
      setNavigator({
        mediaDevices: {
          getUserMedia() {
            const error = new Error('denied')
            error.name = 'NotAllowedError'
            throw error
          },
        },
      })
    }, async () => {
      const body = JSON.parse(await audioPlugin('request_recording_permissions', '{}'))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'permission_denied')
    })
  })

  test('playlist next wraps only when loop is all', async () => {
    await withAudio(async () => {
      const created = JSON.parse(await audioPlugin('create_audio_playlist', JSON.stringify({
        sources: ['https://example.com/1.mp3', 'https://example.com/2.mp3'],
        loop: 'none',
      })))
      const id = created.data.id
      await audioPlugin('playlist_skip_to', JSON.stringify({ id, index: 1 }))
      await audioPlugin('playlist_next', JSON.stringify({ id }))
      const stayed = JSON.parse(await audioPlugin('playlist_get_status', JSON.stringify({ id })))
      assert.equal(stayed.data.current_index, 1)
      assert.equal(stayed.data.loop, 'none')
      await audioPlugin('playlist_set_loop', JSON.stringify({ id, loop: 'all' }))
      await audioPlugin('playlist_next', JSON.stringify({ id }))
      const wrapped = JSON.parse(await audioPlugin('playlist_get_status', JSON.stringify({ id })))
      assert.equal(wrapped.data.current_index, 0)
      const events = JSON.parse(await audioPlugin('playlist_take_events', JSON.stringify({ id })))
      assert.equal(events.data.at(-1).current_index, 0)
      assert.equal(events.data.at(-1).previous_index, 1)
    })
  })
})

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

/**
 * @param {() => void} install
 * @param {() => Promise<void>} run
 */
async function withHost(install, run) {
  const previousWindow = globalThis.window
  install()
  try {
    await run()
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else delete globalThis.navigator
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
}

/** @param {unknown} value */
function setNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  })
}

/** @param {() => Promise<void>} run */
async function withAudio(run) {
  await withHost(() => {
    class FakeAudio {
      constructor() {
        this.src = ''
        this.currentTime = 0
        this.duration = 12
        this.paused = true
        this.volume = 1
        this.muted = false
        this.loop = false
        this.playbackRate = 1
        this.readyState = 4
        this.networkState = 1
        this.preload = 'auto'
        this.crossOrigin = null
        this.listeners = {}
      }

      addEventListener(name, handler) {
        this.listeners[name] = handler
      }

      play() {
        this.paused = false
        return Promise.resolve()
      }

      pause() {
        this.paused = true
      }

      load() {}
    }
    globalThis.window = {
      Audio: FakeAudio,
      MediaMetadata: class MediaMetadata {
        constructor(data) { this.data = data }
      },
    }
    setNavigator({
      mediaSession: { metadata: null, setPositionState() {} },
      mediaDevices: {
        async getUserMedia() {
          return { getTracks: () => [] }
        },
      },
    })
  }, run)
}
