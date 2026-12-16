// @ts-check
import { Worker } from 'node:worker_threads'
import { log } from './log.js'

/**
 * @typedef {{ match: RegExp, phase: string }} Phase a line that starts a phase, and what to call it
 * @typedef {{
 *   phases: Phase[],
 *   passed?: RegExp,
 *   started?: RegExp, a test starting; its first set capture group is the test's name
 *   heartbeat?: number,
 *   initial?: string, the phase to report before the tool has printed one, so the wait is visible immediately
 *   silent?: number, how long with no output before saying the tool has produced nothing
 *   tool?: string, the command name used in that silence warning
 *   log?: string, the log path named in that silence warning
 *   now?: () => number,
 *   print?: (message: string) => void, when set, every line is appended here. Omit it to rewrite one line on a terminal.
 *   schedule?: (callback: () => void, ms: number) => { stop: () => void },
 * }} ProgressOptions
 */

/** How often a long command says it is still working. */
export const HEARTBEAT_MS = 8_000

/** How long with no output before a command says the tool has produced nothing. */
export const SILENT_MS = 24_000

/**
 * Turns a long build's output into a few progress lines: one when it enters a new phase
 * (compiling, linking, running tests, ...), and a heartbeat while a phase runs long, so a
 * multi-minute check never looks stuck. `initial` is that phase before the tool has printed
 * anything, so the first heartbeat does not wait for a compile line. Full output still goes
 * to the log file.
 * @param {ProgressOptions} options
 */
export function createProgress({ phases, passed, started, heartbeat = HEARTBEAT_MS, initial = null, silent = SILENT_MS, tool = null, log: logFile = null, now = Date.now, print, schedule = interval }) {
  // A caller that supplies print is sharing the terminal (a check of several apps) or a test.
  // Those lines append. One command on a terminal rewrites a single status line.
  const append = print
  const live = append === undefined
  const begun = now()
  /** @type {string | null} */
  let current = initial
  let reached = -1
  let seen = false
  let warned = false
  let tests = 0
  /** @type {string | null} the test running now, named in the heartbeat so a slow UI test doesn't look like a hang */
  let running = null
  const elapsed = () => `${Math.round((now() - begun) / 1000)}s`
  const testsSoFar = () => (passed && tests ? `, ${tests} test${tests === 1 ? '' : 's'} passed so far` : '')
  /** @param {string} message @param {boolean} rewrite */
  const emit = (message, rewrite) => {
    if (!live) {
      append(message)
      return
    }
    if (!rewrite) log.statusEnd()
    log.status(message)
  }

  const timer = schedule(() => {
    // Lines that are not a phase still count as output. Only a tool that has printed nothing
    // gets the warning, so Gradle configuration is not reported as a hang.
    if (!seen && tool && now() - begun >= silent && !warned) {
      warned = true
      emit(`no output yet from ${tool}${logFile ? `; see ${logFile}` : ''}`, false)
      return
    }
    if (current) emit(`still ${current}… (${elapsed()}${testsSoFar()}${running ? `, now: ${running}` : ''})`, true)
  }, heartbeat)

  return {
    /** @param {string} line */
    onLine(line) {
      seen = true
      if (passed?.test(line)) {
        tests++
        running = null
      }
      const match = started && line.match(started)
      const name = match && (match[1] ?? match[2])
      if (name) running = name
      // Phases only move forward: Xcode builds the app and then the test bundle, which would
      // otherwise flip between compiling and linking.
      const index = phases.findIndex((p) => p.match.test(line))
      if (index > reached) {
        reached = index
        current = phases[index].phase
        emit(`${current}… (${elapsed()})`, false)
      }
    },
    stop() {
      timer.stop()
      if (live) log.statusEnd()
    },
  }
}

/** @param {() => void} callback @param {number} ms */
function interval(callback, ms) {
  const id = setInterval(callback, ms)
  id.unref()
  return { stop: () => clearInterval(id) }
}

const HOLD_SCRIPT = `
const { parentPort, workerData } = require('node:worker_threads')
const { label, started, heartbeat, done, live } = workerData
const flag = new Int32Array(done)
let wrote = false
const id = setInterval(() => {
  const seconds = Math.round((Date.now() - started) / 1000)
  const text = '             still ' + label + '… (' + seconds + 's)'
  if (live) {
    wrote = true
    process.stdout.write('\\r\\x1b[2K' + text)
  } else {
    process.stdout.write(text + '\\n')
  }
}, heartbeat)
parentPort.on('message', () => {
  clearInterval(id)
  if (live && wrote) process.stdout.write('\\n')
  Atomics.store(flag, 0, 1)
  Atomics.notify(flag, 0)
})
`

/**
 * Prints a heartbeat while the caller is blocked in a synchronous command.
 * spawnSync does not run timers on this thread, so the tick lives in a worker.
 * The first line waits for one interval; the step printed just before already said what started.
 * stop() returns only after the worker has stopped writing.
 * @param {string} label
 */
export function hold(label) {
  const done = new SharedArrayBuffer(4)
  const flag = new Int32Array(done)
  const live = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR
  const worker = new Worker(HOLD_SCRIPT, {
    eval: true,
    workerData: { label, started: Date.now(), heartbeat: HEARTBEAT_MS, done, live },
  })
  worker.unref()
  return {
    stop() {
      worker.postMessage('stop')
      Atomics.wait(flag, 0, 0, 2000)
    },
  }
}

/** Phases of `xcodebuild build` and `xcodebuild test`, from its plain (non -quiet) output. */
export const XCODE_PHASES = [
  // A cold build first precompiles the system modules it imports, which takes a while.
  { match: /^(SwiftExplicitDependency\w*|ScanDependencies|PrecompileModule)\b/, phase: 'preparing modules' },
  { match: /^(SwiftDriver|SwiftCompile|CompileSwift|CompileC|CompileAssetCatalog|CompileXCStrings)\b/, phase: 'compiling' },
  // Not the tiny __preview.dylib stub Xcode links before compiling anything.
  { match: /^Ld (?!.*__preview\.dylib)/, phase: 'linking' },
  { match: /^(Testing started|Test [Ss]uite '.*' started|◇ Test run started)/, phase: 'running tests' },
]

/**
 * A passed test in xcodebuild's output: Swift Testing (`✔ Test "..." passed`) or XCTest
 * (`Test Case '...' passed`, or `Test case '...' passed` when tests run in parallel).
 */
export const XCODE_PASSED = /^(✔ Test ".*" passed|Test [Cc]ase '.*' passed)/

/** A test starting: Swift Testing (`◇ Test "name" started.`) or XCTest (`Test Case '-[Class test]' started.`). */
export const XCODE_STARTED = /^(?:◇ Test "(.*)" started|Test Case '-\[(?:\S+ )?(\S+)\]' started)/

/** Phases of `npm run check` in the web app, from tsc (silent on success), Vitest, and Vite. */
export const WEB_PHASES = [
  { match: /\b(vitest|Test Files|Tests\s+\d+)\b/, phase: 'running tests' },
  { match: /\b(vite v|building for production|built in)\b/, phase: 'building' },
]

/** Phases of the Gradle tasks `make check-android` runs, from `--console=plain` output. */
export const GRADLE_PHASES = [
  { match: /^> Task :app:compile\w*Kotlin/, phase: 'compiling' },
  { match: /^> Task :app:(dexBuilder|mergeProjectDex|package)\w*/, phase: 'packaging' },
  { match: /^> Task :app:test\w*UnitTest\b/, phase: 'running unit tests' },
  { match: /^> Task :app:install\w*/, phase: 'installing' },
]
