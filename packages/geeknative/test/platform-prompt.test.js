import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createPlatformPromptState,
  formatPlatformList,
  reducePlatformPrompt,
  renderPlatformPrompt,
  selectedPlatforms,
} from '../src/lib/platform-prompt.js'

test('formatPlatformList joins one, two, or three names', () => {
  assert.equal(formatPlatformList(['web']), 'web')
  assert.equal(formatPlatformList(['ios', 'android']), 'iOS and Android')
  assert.equal(formatPlatformList(['ios', 'android', 'web']), 'iOS, Android and web')
})

test('the prompt starts with every app selected', () => {
  const state = createPlatformPromptState()
  assert.deepEqual(selectedPlatforms(state), ['ios', 'android', 'web'])
  assert.match(renderPlatformPrompt(state), /> \[x\] iOS\n {2}\[x\] Android\n {2}\[x\] Web/)
})

test('space toggles the highlighted app and enter confirms the rest', () => {
  let state = createPlatformPromptState()
  state = reducePlatformPrompt(state, ' ')
  assert.deepEqual(selectedPlatforms(state), ['android', 'web'])
  state = reducePlatformPrompt(state, '\u001b[B')
  state = reducePlatformPrompt(state, '\u001b[B')
  state = reducePlatformPrompt(state, ' ')
  assert.equal(state.cursor, 2)
  assert.deepEqual(selectedPlatforms(state), ['android'])
  state = reducePlatformPrompt(state, '\r')
  assert.equal(state.done, true)
  assert.deepEqual(selectedPlatforms(state), ['android'])
})

test('enter with nothing selected stays open', () => {
  let state = createPlatformPromptState()
  for (const key of [' ', '\u001b[B', ' ', '\u001b[B', ' ']) state = reducePlatformPrompt(state, key)
  state = reducePlatformPrompt(state, '\n')
  assert.equal(state.done, false)
  assert.equal(state.empty, true)
  assert.match(renderPlatformPrompt(state), /Select at least one app/)
  state = reducePlatformPrompt(state, ' ')
  assert.equal(state.empty, false)
  assert.deepEqual(selectedPlatforms(state), ['web'])
})

test('up from the first row wraps to web', () => {
  const state = reducePlatformPrompt(createPlatformPromptState(), '\u001b[A')
  assert.equal(state.cursor, 2)
})
