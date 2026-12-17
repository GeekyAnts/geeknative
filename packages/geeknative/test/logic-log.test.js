import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLogicLogLine } from '../src/commands/run.js'

test('isLogicLogLine keeps logic failures and Android fatals', () => {
  assert.equal(isLogicLogLine('logic: panic in logic/src/settings_logic.rs:45:5: boom'), true)
  assert.equal(isLogicLogLine('E/geeknative-logic(123): logic: HTTP 404: missing at logic/src/api/items.rs:12:5'), true)
  assert.equal(isLogicLogLine('FATAL EXCEPTION: main'), true)
  assert.equal(isLogicLogLine('E/AndroidRuntime(99): crash'), true)
  assert.equal(isLogicLogLine('D/ViewRootImpl: draw'), false)
})
