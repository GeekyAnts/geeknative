import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import { pause, record, reset, resume, setEnabled, snapshot } from '../web/collector.js'
import { devtoolsPlugin } from '../web/plugin.js'
import { classifyReason, noteViteHotUpdate, resetHotReloadSignal, watchViteHot } from '../web/reason.js'
import { measure, track } from '../web/track.js'

describe('collector', { concurrency: false }, () => {
  beforeEach(() => {
    setEnabled(true)
    reset()
  })

  test('aggregates updates, durations, and instance rows', () => {
    record({ component: 'HomeScreen', durationMs: 1.2, reason: 'unknown', timestamp: 10 })
    record({ component: 'AppCard', instanceId: 'home.welcome', durationMs: 0.3, reason: 'unknown', timestamp: 11 })
    record({ component: 'AppCard', instanceId: 'home.welcome', durationMs: 0.5, reason: 'hot_reload', timestamp: 12 })
    const body = snapshot()
    assert.equal(body.totalUpdates, 3)
    const card = body.components.find((row) => row.component === 'AppCard')
    assert.equal(card.updates, 2)
    assert.equal(card.lastDurationMs, 0.5)
    assert.equal(card.maxDurationMs, 0.5)
    assert.equal(card.averageDurationMs, 0.4)
    assert.equal(card.hotReload, 1)
    assert.equal(card.unknown, 1)
    assert.equal(card.instances[0].instanceId, 'home.welcome')
    assert.equal(card.instances[0].updates, 2)
  })

  test('pause ignores new events and reset clears metrics', () => {
    record({ component: 'SettingsScreen', durationMs: 2, timestamp: 1 })
    pause()
    record({ component: 'SettingsScreen', durationMs: 4, timestamp: 2 })
    assert.equal(snapshot().totalUpdates, 1)
    resume()
    record({ component: 'SettingsScreen', durationMs: 3, timestamp: 3 })
    assert.equal(snapshot().totalUpdates, 2)
    reset()
    assert.equal(snapshot().totalUpdates, 0)
    assert.equal(snapshot().components.length, 0)
  })

  test('disabled recording is a no-op', () => {
    setEnabled(false)
    record({ component: 'HomeScreen', durationMs: 1, timestamp: 1 })
    assert.equal(snapshot().totalUpdates, 0)
  })
})

describe('web host', { concurrency: false }, () => {
  beforeEach(() => {
    setEnabled(true)
    reset()
  })

  test('an unknown method is an error envelope', async () => {
    const body = JSON.parse(await devtoolsPlugin('buzz', '{}'))
    assert.equal(body.ok, false)
    assert.equal(body.code, 'method_not_found')
  })

  test('track defaults instance id and reason', () => {
    track('HomeScreen')
    const row = snapshot().components[0]
    assert.equal(row.component, 'HomeScreen')
    assert.equal(row.instances[0].instanceId, 'HomeScreen')
    assert.equal(row.unknown, 1)
  })

  test('classifies hot_reload only after a Vite HMR update', () => {
    resetHotReloadSignal()
    assert.equal(classifyReason(undefined), 'unknown')
    assert.equal(classifyReason('unknown'), 'unknown')
    assert.equal(classifyReason('state_update'), 'state_update')
    const listeners = []
    watchViteHot({ on: (event, listener) => listeners.push([event, listener]) })
    assert.equal(listeners[0][0], 'vite:afterUpdate')
    listeners[0][1]()
    noteViteHotUpdate()
    assert.equal(classifyReason(undefined), 'hot_reload')
    track('HomeScreen')
    assert.equal(snapshot().components[0].hotReload, 1)
    resetHotReloadSignal()
  })

  test('measure records a duration around the body', () => {
    const value = measure('AppCard', () => 7, { instanceId: 'home.welcome' })
    assert.equal(value, 7)
    const row = snapshot().components[0]
    assert.equal(row.component, 'AppCard')
    assert.equal(row.instances[0].instanceId, 'home.welcome')
    assert.ok(row.lastDurationMs >= 0)
  })

  test('snapshot pause reset and resume use the collector', async () => {
    record({ component: 'HomeScreen', durationMs: 1, timestamp: 1 })
    assert.equal(JSON.parse(await devtoolsPlugin('snapshot', '{}')).data.totalUpdates, 1)
    assert.deepEqual(JSON.parse(await devtoolsPlugin('pause', '{}')), { ok: true, data: null })
    record({ component: 'HomeScreen', durationMs: 1, timestamp: 2 })
    assert.equal(JSON.parse(await devtoolsPlugin('snapshot', '{}')).data.totalUpdates, 1)
    assert.deepEqual(JSON.parse(await devtoolsPlugin('resume', '{}')), { ok: true, data: null })
    assert.deepEqual(JSON.parse(await devtoolsPlugin('reset', '{}')), { ok: true, data: null })
    assert.equal(JSON.parse(await devtoolsPlugin('snapshot', '{}')).data.totalUpdates, 0)
  })
})
