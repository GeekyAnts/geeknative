import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLogicLogLine } from '../src/commands/run.js'
import { createReportFilter, formatDevReport, parseBuildDiagnostic } from '../src/commands/dev-error.js'

test('isLogicLogLine keeps logic failures and Android fatals', () => {
  assert.equal(isLogicLogLine('logic: panic: boom'), true)
  assert.equal(isLogicLogLine('E/geeknative-logic(123): logic: HTTP 404: missing'), true)
  assert.equal(isLogicLogLine('build: cannot find foo in scope'), true)
  assert.equal(isLogicLogLine('FATAL EXCEPTION: main'), true)
  assert.equal(isLogicLogLine('E/AndroidRuntime(99): crash'), true)
  assert.equal(isLogicLogLine('D/ViewRootImpl: draw'), false)
})

test('a traced report keeps its following lines', () => {
  const keep = createReportFilter()
  assert.equal(keep('logic: HTTP 404: missing'), true)
  assert.equal(keep('  at logic/src/api/items.rs:12:5'), true)
  assert.equal(keep('  in list_items'), true)
  assert.equal(keep('  trace:'), true)
  assert.equal(keep('    0: settings_logic'), true)
  assert.equal(keep('E/geeknative-logic(123):   at logic/src/api/items.rs:12:5'), true)
  assert.equal(keep('D/ViewRootImpl: draw'), false)
  assert.equal(keep('  at leftover'), false)
})

test('formatDevReport prints the message, location, export, and trace', () => {
  const text = formatDevReport({
    kind: 'runtime',
    message: 'HTTP 404: missing',
    location: { file: 'logic/src/api/items.rs', line: 12, column: 5 },
    at: 'list_items',
    trace: '0: items\n1: sdk',
  })
  assert.equal(
    text,
    'logic: HTTP 404: missing\n  at logic/src/api/items.rs:12:5\n  in list_items\n  trace:\n    0: items\n    1: sdk',
  )
  assert.match(formatDevReport({ kind: 'build', message: 'cannot find foo' }), /^build: cannot find foo/)
})

test('parseBuildDiagnostic reads cargo, xcode, and kotlin errors', () => {
  const cargo = parseBuildDiagnostic('error[E0425]: cannot find value `missing`\n --> logic/src/settings_logic.rs:45:5\n')
  assert.equal(cargo.message, 'cannot find value `missing`')
  assert.deepEqual(cargo.location, { file: 'logic/src/settings_logic.rs', line: 45, column: 5 })
  assert.match(cargo.trace, /error\[E0425\]/)

  const xcode = parseBuildDiagnostic('/App/Home.swift:8:20: error: cannot find \'name\' in scope\n')
  assert.equal(xcode.message, "cannot find 'name' in scope")
  assert.equal(xcode.location.file, '/App/Home.swift')
  assert.equal(xcode.location.line, 8)

  const kotlin = parseBuildDiagnostic('e: file:///Settings.kt: (12, 5): unresolved reference\n')
  assert.equal(kotlin.message, 'unresolved reference')
  assert.equal(kotlin.location.line, 12)
  assert.equal(kotlin.location.column, 5)

  assert.equal(parseBuildDiagnostic('no diagnostic here').message, 'build failed')
})
