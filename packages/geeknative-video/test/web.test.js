import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { resetSession, videoPlugin } from '../web/plugin.js'

describe('web host', { concurrency: false }, () => {

test('an unknown method is an error envelope', () => {
  resetSession()
  const body = JSON.parse(videoPlugin('fly', '{}'))
  assert.equal(body.ok, false)
  assert.equal(body.code, 'method_not_found')
})

test('play and replay need a source', () => {
  resetSession()
  assert.equal(JSON.parse(videoPlugin('play', '{}')).code, 'no_source')
  assert.equal(JSON.parse(videoPlugin('replay', '{}')).code, 'no_source')
  const status = JSON.parse(videoPlugin('get_status', '{}')).data
  assert.equal(status.status, 'idle')
  assert.equal(status.playing, false)
  assert.equal(status.volume, 1)
  assert.equal(status.loop, false)
  assert.equal(status.uri, undefined)
})

test('replace, seek, and playback update the media element', () => {
  const video = fakeVideo()
  const previous = globalThis.document
  globalThis.document = { createElement: () => video }
  resetSession()
  try {
    const replaced = JSON.parse(videoPlugin('replace', JSON.stringify({ uri: 'https://example.com/a.mp4' })))
    assert.equal(replaced.ok, true)
    assert.equal(video.src, 'https://example.com/a.mp4')
    let status = JSON.parse(videoPlugin('get_status', '{}')).data
    assert.equal(status.status, 'loading')
    assert.equal(status.uri, 'https://example.com/a.mp4')

    videoPlugin('set_volume', JSON.stringify({ volume: 1.4 }))
    videoPlugin('set_muted', JSON.stringify({ muted: true }))
    videoPlugin('set_loop', JSON.stringify({ loop: true }))
    videoPlugin('set_playback_rate', JSON.stringify({ rate: 20 }))
    assert.equal(video.volume, 1)
    assert.equal(video.muted, true)
    assert.equal(video.loop, true)
    status = JSON.parse(videoPlugin('get_status', '{}')).data
    assert.equal(status.playback_rate, 16)
    assert.equal(status.volume, 1)
    assert.equal(status.muted, true)
    assert.equal(status.loop, true)

    assert.equal(JSON.parse(videoPlugin('play', '{}')).ok, true)
    assert.equal(video.playing, true)
    videoPlugin('seek_by', JSON.stringify({ seconds: 3 }))
    assert.equal(video.currentTime, 3)
    videoPlugin('set_current_time', JSON.stringify({ seconds: -4 }))
    assert.equal(video.currentTime, 0)
    videoPlugin('pause', '{}')
    assert.equal(video.playing, false)

    videoPlugin('replay', '{}')
    assert.equal(video.currentTime, 0)
    assert.equal(video.playing, true)

    videoPlugin('replace', JSON.stringify({ uri: null }))
    status = JSON.parse(videoPlugin('get_status', '{}')).data
    assert.equal(status.status, 'idle')
    assert.equal(status.playing, false)
    assert.equal(status.uri, undefined)
    assert.equal(status.volume, 1)
    assert.equal(status.loop, true)
  } finally {
    if (previous) globalThis.document = previous
    else delete globalThis.document
    resetSession()
  }
})

test('a seek stops at the known duration', () => {
  /** @type {Record<string, () => void>} */
  const listeners = {}
  const video = fakeVideo()
  video.duration = 10
  video.addEventListener = (name, fn) => {
    listeners[name] = fn
  }
  const previous = globalThis.document
  globalThis.document = { createElement: () => video }
  resetSession()
  try {
    videoPlugin('replace', JSON.stringify({ uri: 'https://example.com/a.mp4' }))
    listeners.loadedmetadata()
    videoPlugin('set_current_time', JSON.stringify({ seconds: 40 }))
    const status = JSON.parse(videoPlugin('get_status', '{}')).data
    assert.equal(status.status, 'readyToPlay')
    assert.equal(status.duration, 10)
    assert.equal(status.current_time, 10)
    assert.equal(video.currentTime, 10)
  } finally {
    if (previous) globalThis.document = previous
    else delete globalThis.document
    resetSession()
  }
})

test('volume, rate, and seconds must be numbers', () => {
  resetSession()
  assert.equal(JSON.parse(videoPlugin('set_volume', '{}')).code, 'invalid_payload')
  assert.equal(JSON.parse(videoPlugin('set_playback_rate', JSON.stringify({ rate: 'fast' }))).code, 'invalid_payload')
  assert.equal(JSON.parse(videoPlugin('seek_by', JSON.stringify({ seconds: null }))).code, 'invalid_payload')
  assert.equal(JSON.parse(videoPlugin('replace', '{}')).message, 'replace needs a uri')
})

})

/** @returns {Record<string, unknown>} */
function fakeVideo() {
  return {
    src: '',
    volume: 1,
    muted: false,
    loop: false,
    playbackRate: 1,
    currentTime: 0,
    playsInline: false,
    preload: '',
    playing: false,
    style: {},
    __geeknativeUri: null,
    play() {
      this.playing = true
    },
    pause() {
      this.playing = false
    },
    load() {},
    removeAttribute() {
      this.src = ''
    },
    addEventListener() {},
  }
}
