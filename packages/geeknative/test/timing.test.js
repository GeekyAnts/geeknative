import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPhaseTimer, formatDuration, formatPhases } from '../src/lib/timing.js'

test('formatDuration stays in milliseconds under a second and rounds longer spans', () => {
  assert.equal(formatDuration(0), '0ms')
  assert.equal(formatDuration(849.4), '849ms')
  assert.equal(formatDuration(1000), '1s')
  assert.equal(formatDuration(1200), '1.2s')
  assert.equal(formatDuration(9500), '9.5s')
  assert.equal(formatDuration(9960), '10s')
  assert.equal(formatDuration(12_400), '12s')
})

test('phase timer records steps in order and formats them with a total', () => {
  let t = 0
  const timer = createPhaseTimer(() => t)
  timer.time('prepare', () => { t += 400 })
  timer.time('host', () => { t += 2500 })
  assert.deepEqual(timer.phases, [
    { name: 'prepare', ms: 400 },
    { name: 'host', ms: 2500 },
  ])
  assert.equal(formatPhases(timer.phases), 'prepare 400ms, host 2.5s, total 2.9s')
  assert.equal(formatPhases([]), '')
})
