// @ts-check
import { existsSync } from 'node:fs'
import path from 'node:path'
import { readApp } from '../codegen/app.js'
import { readConfig } from '../codegen/config.js'
import { dotenvForChild, requestedEnvironment } from '../lib/env.js'
import { runLogged } from '../lib/exec.js'
import { CliError, color, log } from '../lib/log.js'
import { createProgress, GRADLE_PHASES, XCODE_PHASES } from '../lib/progress.js'
import { findAndroidSdk, pickSimulator, writeLocalProperties, XCODE_AGENT_SETTINGS } from '../lib/toolchains.js'
import { gen } from './gen.js'
import { androidAbiForRun } from './run.js'
import { runPlatformChecks } from './check.js'

export const PLATFORMS = ['ios', 'android', 'web']

/**
 * Compiles the requested apps without the test gate.
 * iOS is `xcodebuild build` for the simulator. Android is `assembleDebug` (no Robolectric).
 * Web type-checks and does not run Vitest or a production build.
 * Shared logic compiles the simulator slice, or the Android ABI that `run` would install.
 * @param {string} root
 * @param {string[]} targets
 */
export async function build(root, targets) {
  const projectPlatforms = readApp(root).platforms
  const everything = !targets.length || targets.includes('all')
  const wanted = everything ? [...projectPlatforms] : targets
  for (const target of wanted) {
    if (!PLATFORMS.includes(target)) {
      throw new CliError(`Unknown build "${target}". Use: all, ${PLATFORMS.join(', ')}.`)
    }
    if (!projectPlatforms.includes(target)) {
      throw new CliError(`${target} is not in this project. contracts/app.json platforms: ${projectPlatforms.join(', ')}.`)
    }
  }

  const platforms = wanted.filter((target) => PLATFORMS.includes(target))
  const androidAbi = platforms.includes('android') ? androidAbiForRun(root) : undefined
  gen(root, {
    quiet: true,
    platforms,
    active: platforms.some((platform) => platform === 'ios' || platform === 'android'),
    androidAbi,
  })

  /** @type {string | undefined} */
  let environment
  try {
    environment = requestedEnvironment(readConfig(root).environments)
  } catch (error) {
    log.fail('config', /** @type {Error} */ (error).message)
    process.exitCode = 1
    return
  }
  if (environment) log.step('config', `building the ${environment} environment`)

  const runnable = platforms.filter((platform) => platform !== 'ios' || process.platform === 'darwin')
  if (platforms.includes('ios') && process.platform !== 'darwin') {
    log.warn('ios', 'skipped: iOS builds need macOS with Xcode')
  }

  let failed = false
  const outcomes = await runPlatformChecks(runnable, (platform) => COMPILE[platform](root, environment))
  for (const { platform, result, seconds } of outcomes) {
    const elapsed = `${seconds}s`
    if (result.ok) log.ok(platform, `${result.summary} ${color.dim(`(${elapsed})`)}`)
    else {
      failed = true
      log.fail(platform, `${result.summary} ${color.dim(`(${elapsed}, full log: ${result.log})`)}`)
      for (const line of result.details.slice(0, 25)) log.detail(line)
    }
  }
  if (failed) process.exitCode = 1
}

/** @typedef {{ ok: boolean, summary: string, details: string[], log: string }} BuildResult */

/** @param {string} root @param {string} platform */
const logFileFor = (root, platform) => path.join(root, '.geeknative', 'logs', `${platform}-build.log`)

/** @type {Record<string, (root: string, environment?: string) => Promise<BuildResult>>} */
const COMPILE = {
  async ios(root, environment) {
    const logFile = logFileFor(root, 'ios')
    const simulator = pickSimulator()
    if (!simulator) return fail('no iPhone simulator found; run `make doctor`', [], root, logFile)
    log.step('ios', `compiling for ${simulator.name} (${simulator.runtime})…`)
    const progress = createProgress({ phases: XCODE_PHASES, print: (message) => log.detail(`ios: ${message}`) })
    const { code, lines } = await runLogged(
      'xcodebuild',
      [
        'build',
        '-project', 'App.xcodeproj',
        '-scheme', 'App',
        '-destination', `id=${simulator.udid}`,
        '-derivedDataPath', '.build/DerivedData',
        ...(environment ? [`APP_ENVIRONMENT=${environment}`] : []),
        ...XCODE_AGENT_SETTINGS,
      ],
      { cwd: path.join(root, 'apps', 'ios'), logFile, onLine: progress.onLine },
    )
    progress.stop()
    if (code === 0) return { ok: true, summary: 'build passed', details: [], log: path.relative(root, logFile) }
    const details = unique(lines.filter((line) => /error:|\*\* BUILD FAILED/.test(line)).map((line) => line.trim()))
    return fail(details.length ? 'build failed' : `xcodebuild exited with ${code}`, details, root, logFile)
  },

  async android(root, environment) {
    const logFile = logFileFor(root, 'android')
    const sdk = findAndroidSdk(root)
    if (!sdk) return fail('Android SDK not found; run `make doctor`', [], root, logFile)
    if (!existsSync(path.join(root, 'apps', 'android', 'local.properties'))) writeLocalProperties(root, sdk)
    log.step('android', 'assembling the debug app…')
    const progress = createProgress({ phases: GRADLE_PHASES, print: (message) => log.detail(`android: ${message}`) })
    const { code, lines } = await runLogged(
      './gradlew',
      [':app:assembleDebug', '--console=plain', '--warning-mode=summary', ...(environment ? [`-PappEnvironment=${environment}`] : [])],
      { cwd: path.join(root, 'apps', 'android'), logFile, onLine: progress.onLine },
    )
    progress.stop()
    if (code === 0) return { ok: true, summary: 'debug app assembled', details: [], log: path.relative(root, logFile) }
    const details = unique(lines.filter((line) => /^(e: |\* What went wrong|.*error:)/.test(line) || /^> /.test(line)).map((line) => line.trim()))
    return fail('build failed', details, root, logFile)
  },

  async web(root, environment) {
    const logFile = logFileFor(root, 'web')
    if (!existsSync(path.join(root, 'node_modules'))) return fail('dependencies missing; run `npm install`', [], root, logFile)
    log.step('web', 'type-checking…')
    const { code, lines } = await runLogged('npm', ['run', 'typecheck', '--workspace', 'apps/web', '--silent'], {
      cwd: root,
      logFile,
      env: { ...dotenvForChild(root), NO_COLOR: '1', ...(environment ? { VITE_APP_ENVIRONMENT: environment } : {}) },
    })
    if (code === 0) return { ok: true, summary: 'types passed', details: [], log: path.relative(root, logFile) }
    const details = unique(lines.filter((line) => /error TS\d+|Error:/.test(line)).map((line) => line.trim()))
    return fail('type-check failed', details, root, logFile)
  },
}

/** @param {string} summary @param {string[]} details @param {string} root @param {string} logFile @returns {BuildResult} */
function fail(summary, details, root, logFile) {
  return { ok: false, summary, details, log: path.relative(root, logFile) }
}

/** @param {string[]} lines */
const unique = (lines) => [...new Set(lines)]
