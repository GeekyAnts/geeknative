import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createProgress, GRADLE_PHASES, WEB_PHASES, XCODE_PASSED, XCODE_PHASES, XCODE_STARTED, hold } from '../src/lib/progress.js'

/** A progress reporter on a fake clock, recording what it prints. */
function fakeProgress(options) {
  let time = 0
  /** @type {() => void} */
  let tick = () => {}
  const printed = []
  const progress = createProgress({
    ...options,
    now: () => time,
    print: (message) => printed.push(message),
    schedule: (callback) => ((tick = callback), { stop: () => (tick = () => {}) }),
  })
  return { progress, printed, advance: (seconds) => ((time += seconds * 1000), tick()) }
}

test('progress: prints each xcodebuild phase once, as it starts', () => {
  const { progress, printed, advance } = fakeProgress({ phases: XCODE_PHASES, passed: XCODE_PASSED })
  progress.onLine('Resolve Package Graph')
  advance(5)
  progress.onLine('SwiftCompile normal arm64 Compiling HomeScreen.swift')
  progress.onLine('SwiftCompile normal arm64 Compiling SettingsScreen.swift')
  advance(40)
  progress.onLine('Ld /path/App.app/App normal')
  progress.onLine('Testing started')
  progress.onLine("Test suite 'HomeTests' started on 'iPhone'")
  progress.onLine("Test case 'HomeTests/showsAppName()' passed on 'iPhone' (0.02 seconds)")
  progress.onLine('✔ Test "AC-home-2: shows the welcome card" passed after 0.002 seconds.')
  progress.onLine("Test Case '-[AppUITests testOpensSettings]' passed (4.1 seconds).")
  progress.onLine('✔ Suite "Home" passed after 0.011 seconds.')
  advance(30)
  progress.stop()
  advance(30)

  assert.deepEqual(printed, [
    'compiling… (5s)',
    'still compiling… (45s)',
    'linking… (45s)',
    'running tests… (45s)',
    'still running tests… (75s, 3 tests passed so far)',
  ])
})

test('progress: phases only move forward, as Xcode builds the app and then its tests', () => {
  const { progress, printed } = fakeProgress({ phases: XCODE_PHASES })
  for (const line of ['SwiftCompile normal arm64 A.swift', 'Ld App', 'SwiftCompile normal arm64 ATests.swift', 'Ld AppTests', 'Testing started']) {
    progress.onLine(line)
  }
  assert.deepEqual(printed, ['compiling… (0s)', 'linking… (0s)', 'running tests… (0s)'])
})

test('progress: a cold Xcode build prepares modules first, and the preview stub is not linking', () => {
  const { progress, printed } = fakeProgress({ phases: XCODE_PHASES })
  for (const line of [
    "Ld /path/App.app/__preview.dylib normal (in target 'App' from project 'App')",
    'SwiftExplicitDependencyGeneratePcm arm64 /path/SwiftUI.pcm',
    "SwiftDriver App normal arm64 com.apple.xcode.tools.swift.compiler (in target 'App')",
    "Ld /path/App.app/App.debug.dylib normal (in target 'App')",
  ]) progress.onLine(line)
  assert.deepEqual(printed, ['preparing modules… (0s)', 'compiling… (0s)', 'linking… (0s)'])
})

test('progress: tests start in any of the forms xcodebuild prints', () => {
  for (const line of ["Test Suite 'All tests' started at 2026-10-30", '◇ Test run started.', "Test suite 'HomeTests' started on 'iPhone'", 'Testing started']) {
    const { progress, printed } = fakeProgress({ phases: XCODE_PHASES })
    progress.onLine(line)
    assert.deepEqual(printed, ['running tests… (0s)'], line)
  }
})

test('progress: the heartbeat names the test that is running', () => {
  const { progress, printed, advance } = fakeProgress({ phases: XCODE_PHASES, passed: XCODE_PASSED, started: XCODE_STARTED })
  progress.onLine('Testing started')
  progress.onLine('◇ Test "AC-home-1: shows the app name" started.')
  progress.onLine('✔ Test "AC-home-1: shows the app name" passed after 0.005 seconds.')
  progress.onLine("Test Case '-[CalendarUITests testMonthNavigation]' started.")
  advance(30)
  progress.onLine("Test Case '-[CalendarUITests testMonthNavigation]' passed (14.2 seconds).")
  advance(30)
  assert.deepEqual(printed, [
    'running tests… (0s)',
    'still running tests… (30s, 1 test passed so far, now: testMonthNavigation)',
    'still running tests… (60s, 2 tests passed so far)',
  ])
})

test('progress: the heartbeat starts from the initial phase, before any tool output', () => {
  const { progress, printed, advance } = fakeProgress({ phases: XCODE_PHASES, initial: 'starting xcodebuild' })
  advance(8)
  progress.onLine('SwiftCompile normal arm64 HomeScreen.swift')
  assert.deepEqual(printed, ['still starting xcodebuild… (8s)', 'compiling… (8s)'])
})

test('progress: says when a tool has produced nothing', () => {
  const { printed, advance } = fakeProgress({
    phases: XCODE_PHASES,
    initial: 'starting xcodebuild',
    tool: 'xcodebuild',
    log: '.geeknative/logs/ios.log',
    silent: 24_000,
  })
  advance(8)
  advance(16)
  assert.deepEqual(printed, [
    'still starting xcodebuild… (8s)',
    'no output yet from xcodebuild; see .geeknative/logs/ios.log',
  ])
})

test('progress: output that is not a phase is not silence', () => {
  const { progress, printed, advance } = fakeProgress({
    phases: XCODE_PHASES,
    initial: 'starting xcodebuild',
    tool: 'xcodebuild',
    log: '.geeknative/logs/ios.log',
    silent: 24_000,
  })
  progress.onLine('Resolve Package Graph')
  advance(24)
  assert.deepEqual(printed, ['still starting xcodebuild… (24s)'])
})

test('progress: the heartbeat says nothing before the first phase', () => {
  const { printed, advance } = fakeProgress({ phases: XCODE_PHASES })
  advance(30)
  assert.deepEqual(printed, [])
})

test('progress: web check moves from tests to the production build', () => {
  const { progress, printed } = fakeProgress({ phases: WEB_PHASES, initial: 'type-checking' })
  progress.onLine(' Test Files  3 passed (3)')
  progress.onLine(' ✓ built in 1.2s')
  assert.deepEqual(printed, ['running tests… (0s)', 'building… (0s)'])
})

test('hold stops before the first heartbeat', () => {
  hold('compiling').stop()
})

test('progress: Gradle tasks map onto compiling, packaging and unit tests', () => {
  const { progress, printed } = fakeProgress({ phases: GRADLE_PHASES })
  for (const line of [
    '> Task :app:preBuild UP-TO-DATE',
    '> Task :app:compileDebugKotlin',
    '> Task :app:compileDebugUnitTestKotlin',
    '> Task :app:dexBuilderDebug',
    '> Task :app:testDebugUnitTest',
  ]) progress.onLine(line)
  assert.deepEqual(printed, ['compiling… (0s)', 'packaging… (0s)', 'running unit tests… (0s)'])
})
