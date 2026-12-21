// @ts-check
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { readApp } from '../codegen/app.js'
import { readConfig } from '../codegen/config.js'
import { dotenvForChild, requestedEnvironment } from '../lib/env.js'
import { runLogged } from '../lib/exec.js'
import { CliError, color, log } from '../lib/log.js'
import { createProgress, GRADLE_PHASES, WEB_PHASES, XCODE_PASSED, XCODE_PHASES, XCODE_STARTED } from '../lib/progress.js'
import { activeAndroidAbi, findAndroidSdk, pickSimulator, writeLocalProperties, XCODE_AGENT_SETTINGS } from '../lib/toolchains.js'
import { hostLibrary } from '../logic/build.js'
import { hasLogic } from '../logic/layout.js'
import { gen } from './gen.js'
import { lint } from './lint.js'

export const PLATFORMS = ['ios', 'android', 'web']

/**
 * Verifies the contracts, then builds and tests the requested apps.
 * Prints a short summary per platform; full output goes to .geeknative/logs/<platform>.log.
 * @param {string} root
 * @param {string[]} targets "all", "contracts", or platform names
 */
export async function check(root, targets) {
  const projectPlatforms = readApp(root).platforms
  const everything = !targets.length || targets.includes('all')
  const wanted = everything ? [...projectPlatforms] : targets
  for (const target of wanted) {
    if (target !== 'contracts' && !PLATFORMS.includes(target)) {
      throw new CliError(`Unknown check "${target}". Use: all, contracts, ${PLATFORMS.join(', ')}.`)
    }
    if (PLATFORMS.includes(target) && !projectPlatforms.includes(target)) {
      throw new CliError(`${target} is not in this project. contracts/app.json platforms: ${projectPlatforms.join(', ')}.`)
    }
  }

  const platforms = /** @type {import('./lint.js').Platform[]} */ (wanted.filter((t) => PLATFORMS.includes(t)))

  let failed = false
  try {
    // One native slice, same as build and run. make gen still compiles every slice.
    gen(root, {
      check: true,
      platforms,
      active: true,
      androidAbi: platforms.includes('android') ? androidAbiForCheck(root) : undefined,
    })
  } catch (error) {
    log.fail('contracts', /** @type {Error} */ (error).message)
    failed = true
  }

  // The rules builds can't enforce (hardcoded text, test IDs, title alignment, stale specs). They
  // run here so they hold even when the agent's hooks aren't loaded. A full check also checks the
  // specs; a single platform's check only checks that app's code, so a platform agent isn't
  // blocked by bookkeeping the lead does at the end.
  if (platforms.length && !lint(root, { platforms, specs: everything })) failed = true

  // GEEKNATIVE_ENV picks which environment discovered from .env the apps are built for.
  // Unset, debug builds use development, as they do in Xcode and Android Studio.
  /** @type {string | undefined} */
  let environment
  try {
    environment = requestedEnvironment(readConfig(root).environments)
  } catch (error) {
    log.fail('config', /** @type {Error} */ (error).message)
    failed = true
  }
  if (environment) log.step('config', `building the ${environment} environment`)

  /** @type {string[]} */
  const runnable = []
  for (const platform of wanted.filter((t) => t !== 'contracts')) {
    if (everything && platform === 'ios' && process.platform !== 'darwin') {
      log.warn('ios', 'skipped: iOS builds need macOS with Xcode')
      continue
    }
    runnable.push(platform)
  }

  // Builds share the machine but not each other's logs. A failure resolves so the
  // other apps still finish, and the summary stays in platform order.
  const solo = runnable.length === 1
  const outcomes = await runPlatformChecks(runnable, (platform) => CHECKS[platform](root, environment, { solo }))
  for (const { platform, result, seconds } of outcomes) {
    const elapsed = `${seconds}s`
    if (result.ok) {
      log.ok(platform, `${result.summary} ${color.dim(`(${elapsed})`)}`)
    } else {
      failed = true
      log.fail(platform, `${result.summary} ${color.dim(`(${elapsed}, full log: ${result.log})`)}`)
      for (const line of result.details.slice(0, 25)) log.detail(line)
      if (result.details.length > 25) log.detail(`… ${result.details.length - 25} more in the log`)
    }
  }
  if (failed) process.exitCode = 1
}

/**
 * Starts every platform check at once. The returned list follows `platforms`.
 * A check that returns a failed result does not cancel the others.
 * @template T
 * @param {string[]} platforms
 * @param {(platform: string) => Promise<T>} run
 * @returns {Promise<{ platform: string, result: T, seconds: number }[]>}
 */
export async function runPlatformChecks(platforms, run) {
  return Promise.all(
    platforms.map(async (platform) => {
      const started = Date.now()
      const result = await run(platform)
      return { platform, result, seconds: Math.round((Date.now() - started) / 1000) }
    }),
  )
}

/** @typedef {{ ok: boolean, summary: string, details: string[], log: string }} CheckResult */

/** @param {string} root @param {string} platform */
const logPath = (root, platform) => path.join(root, '.geeknative', 'logs', `${platform}.log`)

/** @param {string} root @param {string} file */
const shown = (root, file) => path.relative(root, file)

/**
 * The ABI `make check` compiles. Same choice as `make run` when the SDK is present.
 * Without an SDK, pick the host default and let the Android check report the missing SDK.
 * @param {string} root
 */
export function androidAbiForCheck(root) {
  const sdk = findAndroidSdk(root)
  if (!sdk) return process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64'
  return activeAndroidAbi(sdk)
}

/** @type {Record<string, (root: string, environment?: string, options?: { solo?: boolean }) => Promise<CheckResult>>} */
const CHECKS = {
  async ios(root, environment, { solo = false } = {}) {
    const logFile = logPath(root, 'ios')
    if (process.platform !== 'darwin') return fail('iOS builds need macOS with Xcode', [], root, logFile)
    const simulator = pickSimulator()
    if (!simulator) return fail('no iPhone simulator found; run `make doctor`', [], root, logFile)
    const firstBuild = !existsSync(path.join(root, 'apps', 'ios', '.build'))
    log.step('ios', `building and testing on ${simulator.name} (${simulator.runtime})…${firstBuild ? ' (first build: allow a few minutes)' : ''} ${color.dim(`log: ${shown(root, logFile)}`)}`)
    const progress = createProgress({
      phases: XCODE_PHASES,
      passed: XCODE_PASSED,
      started: XCODE_STARTED,
      initial: 'starting xcodebuild',
      tool: 'xcodebuild',
      log: shown(root, logFile),
      // Several apps share the terminal, so each line names its app and stays put.
      ...(solo ? {} : { print: (message) => log.detail(`ios: ${message}`) }),
    })
    const { code, lines } = await runLogged(
      'xcodebuild',
      [
        'test',
        '-project', 'App.xcodeproj',
        '-scheme', 'App',
        '-destination', `id=${simulator.udid}`,
        '-derivedDataPath', '.build/DerivedData',
        // Parallel testing clones and boots a fresh copy of the simulator on every run, which
        // costs minutes; the suite is small enough to run on the simulator itself.
        '-parallel-testing-enabled', 'NO',
        // A build setting on the command line overrides APP_ENVIRONMENT in Config/Debug.xcconfig.
        ...(environment ? [`APP_ENVIRONMENT=${environment}`] : []),
        ...XCODE_AGENT_SETTINGS,
      ],
      // Not -quiet: the progress lines come from xcodebuild's full output (which also goes to the log).
      { cwd: path.join(root, 'apps', 'ios'), logFile, onLine: progress.onLine },
    )
    progress.stop()
    const passed = lines.filter((l) => XCODE_PASSED.test(l)).length
    if (code === 0) return { ok: true, summary: `build and ${passed} tests passed`, details: [], log: shown(root, logFile) }
    const details = unique(
      lines.filter((l) => /(error:|✘|failed|\*\* (BUILD|TEST) FAILED)/.test(l) && !/^\s*$/.test(l)).map((l) => l.trim()),
    )
    return fail(details.length ? 'build or tests failed' : `xcodebuild exited with ${code}`, details, root, logFile)
  },

  async android(root, environment, { solo = false } = {}) {
    const logFile = logPath(root, 'android')
    const sdk = findAndroidSdk(root)
    if (!sdk) return fail('Android SDK not found; run `make doctor`', [], root, logFile)
    if (!existsSync(path.join(root, 'apps', 'android', 'local.properties'))) writeLocalProperties(root, sdk)
    const firstBuild = !existsSync(path.join(root, 'apps', 'android', 'app', 'build'))
    log.step('android', `building and running unit tests…${firstBuild ? ' (the first build downloads Gradle, JDK 21 and dependencies: allow several minutes)' : ''} ${color.dim(`log: ${shown(root, logFile)}`)}`)
    const progress = createProgress({
      phases: GRADLE_PHASES,
      initial: 'starting gradle',
      tool: 'gradle',
      log: shown(root, logFile),
      ...(solo ? {} : { print: (message) => log.detail(`android: ${message}`) }),
    })
    const { code, lines } = await runLogged(
      './gradlew',
      [
        ':app:testDebugUnitTest',
        ':app:assembleDebug',
        '--console=plain',
        '--warning-mode=summary',
        ...(environment ? [`-PappEnvironment=${environment}`] : []),
        // Unit tests run on the JVM and call the Rust cdylib through JNA. The Android .so is the wrong binary.
        ...(hasLogic(root) ? [`-PuniffiLogicLibrary=${hostLibrary(root)}`] : []),
      ],
      { cwd: path.join(root, 'apps', 'android'), logFile, onLine: progress.onLine },
    )
    progress.stop()
    if (code === 0) {
      const tests = junitCount(path.join(root, 'apps', 'android', 'app', 'build', 'test-results', 'testDebugUnitTest'))
      return { ok: true, summary: `build and ${tests} unit tests passed`, details: [], log: shown(root, logFile) }
    }
    const details = unique(
      lines
        .filter((l) => /^(e: |\s*[A-Za-z]+Test > .* FAILED|.*FAILED$|\* What went wrong|.*error:)/.test(l) || /^> /.test(l))
        .map((l) => l.trim())
        .filter((l) => !/^> Task /.test(l) && !/^> Configure project/.test(l)),
    )
    return fail('build or tests failed', details, root, logFile)
  },

  async web(root, environment, { solo = false } = {}) {
    const logFile = logPath(root, 'web')
    if (!existsSync(path.join(root, 'node_modules'))) return fail('dependencies missing; run `npm install`', [], root, logFile)
    log.step('web', `type-checking, testing and building… ${color.dim(`log: ${shown(root, logFile)}`)}`)
    const progress = createProgress({
      phases: WEB_PHASES,
      initial: 'type-checking',
      tool: 'npm',
      log: shown(root, logFile),
      ...(solo ? {} : { print: (message) => log.detail(`web: ${message}`) }),
    })
    const { code, lines } = await runLogged('npm', ['run', 'check', '--workspace', 'apps/web', '--silent'], {
      cwd: root,
      logFile,
      onLine: progress.onLine,
      // .env is passed along so server code that reads process.env (AppSecrets) works during the build.
      env: { ...dotenvForChild(root), NO_COLOR: '1', CI: '1', ...(environment ? { VITE_APP_ENVIRONMENT: environment } : {}) },
    })
    progress.stop()
    const tests = lines.map((l) => l.match(/^\s*Tests\s+(\d+) passed/)?.[1]).filter(Boolean).pop()
    if (code === 0) return { ok: true, summary: tests ? `types, ${tests} tests and build passed` : 'checks passed', details: [], log: shown(root, logFile) }
    const details = unique(
      lines.filter((l) => /(error TS\d+|✗|×|FAIL|Error:|AssertionError|expected)/.test(l)).map((l) => l.trim()),
    )
    return fail('type-check, tests or build failed', details, root, logFile)
  },
}

/** @param {string} summary @param {string[]} details @param {string} root @param {string} logFile @returns {CheckResult} */
function fail(summary, details, root, logFile) {
  return { ok: false, summary, details, log: shown(root, logFile) }
}

/** Total test count from Gradle's JUnit XML reports. @param {string} dir */
function junitCount(dir) {
  if (!existsSync(dir)) return 0
  return readdirSync(dir)
    .filter((file) => file.endsWith('.xml'))
    .reduce((sum, file) => sum + Number(readFileSync(path.join(dir, file), 'utf8').match(/<testsuite[^>]* tests="(\d+)"/)?.[1] ?? 0), 0)
}

/** @param {string[]} lines */
const unique = (lines) => [...new Set(lines)]
