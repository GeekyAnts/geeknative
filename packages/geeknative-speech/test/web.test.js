import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { speechPlugin } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await speechPlugin('sing', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /sing/)
  })

  test('server rendering has no speech engine', async () => {
    const spoken = JSON.parse(await speechPlugin('speak', JSON.stringify({ text: 'Hi' })))
    assert.equal(spoken.ok, false)
    assert.equal(spoken.code, 'speech_unavailable')
    const speaking = JSON.parse(await speechPlugin('is_speaking', '{}'))
    assert.equal(speaking.data, false)
    const voices = JSON.parse(await speechPlugin('get_voices', '{}'))
    assert.deepEqual(voices.data, [])
  })

  test('speak queues an utterance and remembers that speech is in progress', async () => {
    const spoken = []
    const voice = { voiceURI: 'samantha', name: 'Samantha', lang: 'en-US' }
    await withSpeech({
      speaking: false,
      paused: false,
      getVoices: () => [voice],
      speak(message) {
        spoken.push(message)
        this.speaking = true
      },
      cancel() {
        this.speaking = false
        this.paused = false
      },
      pause() {
        this.paused = true
        this.speaking = false
      },
      resume() {
        this.speaking = true
        this.paused = false
      },
    }, async () => {
      const body = JSON.parse(await speechPlugin('speak', JSON.stringify({
        text: 'Hello',
        language: 'en-US',
        pitch: 1.2,
        rate: 0.8,
        volume: 2,
        voice: 'samantha',
      })))
      assert.equal(body.ok, true)
      assert.equal(spoken.length, 1)
      assert.equal(spoken[0].text, 'Hello')
      assert.equal(spoken[0].lang, 'en-US')
      assert.equal(spoken[0].pitch, 1.2)
      assert.equal(spoken[0].rate, 0.8)
      assert.equal(spoken[0].volume, 1)
      assert.equal(spoken[0].voice, voice)
      assert.equal(JSON.parse(await speechPlugin('is_speaking', '{}')).data, true)
      await speechPlugin('pause', '{}')
      assert.equal(JSON.parse(await speechPlugin('is_speaking', '{}')).data, true)
      await speechPlugin('resume', '{}')
      await speechPlugin('stop', '{}')
      assert.equal(JSON.parse(await speechPlugin('is_speaking', '{}')).data, false)
    })
  })

  test('an unknown voice falls back to the first installed voice', async () => {
    const first = { voiceURI: 'alex', name: 'Alex', lang: 'en-US' }
    /** @type {SpeechSynthesisUtterance | undefined} */
    let spoken
    await withSpeech({
      getVoices: () => [first],
      speak(message) {
        spoken = message
      },
    }, async () => {
      await speechPlugin('speak', JSON.stringify({ text: 'Hi', voice: 'missing' }))
      assert.equal(spoken.voice, first)
    })
  })

  test('text past the web limit is rejected before it is queued', async () => {
    let queued = false
    await withSpeech({
      getVoices: () => [],
      speak() {
        queued = true
      },
    }, async () => {
      const body = JSON.parse(await speechPlugin('speak', JSON.stringify({ text: 'a'.repeat(32768) })))
      assert.equal(body.ok, false)
      assert.equal(body.code, 'input_too_long')
      assert.equal(queued, false)
    })
  })

  test('speak without text is invalid', async () => {
    await withSpeech({ getVoices: () => [], speak() {} }, async () => {
      const body = JSON.parse(await speechPlugin('speak', '{}'))
      assert.equal(body.code, 'invalid_payload')
    })
  })

  test('voices wait for the engine and then map to the shared record', async () => {
    const voice = { voiceURI: 'alex', name: 'Alex', lang: 'en-GB' }
    await withSpeech({
      getVoices() {
        return this.ready ? [voice] : []
      },
      ready: false,
    }, async (synth) => {
      const pending = speechPlugin('get_voices', '{}')
      synth.ready = true
      synth.onvoiceschanged()
      const body = JSON.parse(await pending)
      assert.deepEqual(body.data, [{
        identifier: 'alex',
        name: 'Alex',
        quality: 'Default',
        language: 'en-GB',
      }])
    })
  })
})

/**
 * @param {Record<string, unknown>} synth
 * @param {(synth: Record<string, unknown>) => Promise<void>} run
 */
async function withSpeech(synth, run) {
  const previous = globalThis.SpeechSynthesisUtterance
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text
      this.rate = 1
      this.pitch = 1
      this.volume = 1
      this.lang = ''
      this.voice = null
    }
  }
  globalThis.window = { speechSynthesis: synth }
  try {
    await run(synth)
  } finally {
    delete globalThis.window
    if (previous) globalThis.SpeechSynthesisUtterance = previous
    else delete globalThis.SpeechSynthesisUtterance
  }
}
