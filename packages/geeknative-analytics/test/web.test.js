import assert from 'node:assert/strict'
import { afterEach, describe, test } from 'node:test'
import { analyticsPlugin, clearAnalyticsProviders, configureGoogleAnalytics, registerAnalyticsProvider } from '../web/index.js'

describe('web host', { concurrency: false }, () => {
  afterEach(() => {
    clearAnalyticsProviders()
    delete globalThis.document
    delete globalThis.window
  })

  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await analyticsPlugin('buzz', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
    assert.match(body.message, /buzz/)
  })

  test('an empty provider list returns not_configured', async () => {
    const body = JSON.parse(await analyticsPlugin('track', '{"name":"purchase","params":{}}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'not_configured')
  })

  test('a payload that is not JSON is rejected', async () => {
    const body = JSON.parse(await analyticsPlugin('track', 'nope'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'invalid_payload')
    assert.equal(body.message, 'Analytics payload is not JSON')
  })

  test('track and screen fan out to every provider', async () => {
    const first = recording()
    const second = recording()
    registerAnalyticsProvider(first.provider)
    registerAnalyticsProvider(second.provider)
    assert.deepEqual(JSON.parse(await analyticsPlugin('track', '{"name":"purchase","params":{"item":"mug"}}')), {
      ok: true,
      data: null,
    })
    assert.deepEqual(JSON.parse(await analyticsPlugin('screen', '{"name":"Home","params":{}}')), {
      ok: true,
      data: null,
    })
    for (const seen of [first.events, second.events]) {
      assert.deepEqual(seen, [
        { method: 'track', name: 'purchase', params: { item: 'mug' } },
        { method: 'screen', name: 'Home', params: {} },
      ])
    }
  })

  test('events are dropped while collection is disabled', async () => {
    const seen = recording()
    registerAnalyticsProvider(seen.provider)
    await analyticsPlugin('set_collection_enabled', '{"enabled":false}')
    assert.deepEqual(JSON.parse(await analyticsPlugin('track', '{"name":"purchase","params":{}}')), {
      ok: true,
      data: null,
    })
    assert.deepEqual(seen.events, [{ method: 'setCollectionEnabled', enabled: false }])
    await analyticsPlugin('set_collection_enabled', '{"enabled":true}')
    await analyticsPlugin('track', '{"name":"purchase","params":{}}')
    assert.deepEqual(seen.events.at(-1), { method: 'track', name: 'purchase', params: {} })
  })

  test('a missing measurement id does not inject gtag', () => {
    const document = fakeDocument()
    globalThis.document = document
    globalThis.window = {}
    configureGoogleAnalytics('')
    configureGoogleAnalytics(null)
    assert.equal(document.scripts.length, 0)
  })

  test('configureGoogleAnalytics sends screen_view through gtag', async () => {
    const document = fakeDocument()
    globalThis.document = document
    /** @type {unknown[][]} */
    const calls = []
    const window = {
      /** @param {...unknown} args */
      gtag(...args) {
        calls.push(args)
      },
    }
    globalThis.window = window
    configureGoogleAnalytics('G-TEST')
    assert.equal(document.scripts.length, 1)
    assert.match(document.scripts[0].src, /id=G-TEST/)
    calls.length = 0
    await analyticsPlugin('screen', '{"name":"Home","params":{"from":"tab"}}')
    assert.deepEqual(calls, [['event', 'screen_view', { from: 'tab', screen_name: 'Home' }]])
  })
})

function recording() {
  /** @type {Record<string, unknown>[]} */
  const events = []
  return {
    events,
    provider: {
      track(name, params) {
        events.push({ method: 'track', name, params })
      },
      screen(name, params) {
        events.push({ method: 'screen', name, params })
      },
      identify(userId) {
        events.push({ method: 'identify', userId })
      },
      setUserProperty(name, value) {
        events.push({ method: 'setUserProperty', name, value })
      },
      reset() {
        events.push({ method: 'reset' })
      },
      setCollectionEnabled(enabled) {
        events.push({ method: 'setCollectionEnabled', enabled })
      },
    },
  }
}

function fakeDocument() {
  /** @type {{ id: string, async: boolean, src: string }[]} */
  const scripts = []
  return {
    scripts,
    head: {
      /** @param {{ id: string }} node */
      appendChild(node) {
        scripts.push(node)
      },
    },
    /** @param {string} id */
    getElementById(id) {
      return scripts.find((script) => script.id === id) ?? null
    },
    createElement() {
      return { id: '', async: false, src: '' }
    },
  }
}
