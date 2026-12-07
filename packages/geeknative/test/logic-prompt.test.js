import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chosenLogic, createLogicPromptState, reduceLogicPrompt, renderLogicPrompt } from '../src/lib/logic-prompt.js'

test('the logic prompt starts on separate apps', () => {
  const state = createLogicPromptState()
  assert.equal(chosenLogic(state), 'native')
  assert.match(renderLogicPrompt(state), /> Separate on each app\n {2}Shared Rust/)
})

test('down and enter select shared Rust', () => {
  let state = createLogicPromptState()
  state = reduceLogicPrompt(state, '\u001b[B')
  assert.equal(chosenLogic(state), 'shared')
  state = reduceLogicPrompt(state, '\r')
  assert.equal(state.done, true)
  assert.equal(chosenLogic(state), 'shared')
})

test('up from the first row wraps to shared Rust', () => {
  let state = createLogicPromptState()
  state = reduceLogicPrompt(state, '\u001b[A')
  assert.equal(state.cursor, 1)
  assert.equal(chosenLogic(state), 'shared')
  state = reduceLogicPrompt(state, '\n')
  assert.equal(state.done, true)
})
