// @ts-check
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, watch, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { readApp } from '../codegen/app.js'
import { readConfig } from '../codegen/config.js'
import { dotenvForChild, requestedEnvironment } from '../lib/env.js'
import { capture, captureAsync, runInherit, runLogged } from '../lib/exec.js'
import { CliError, color, log } from '../lib/log.js'
import { createProgress, GRADLE_PHASES, XCODE_PHASES } from '../lib/progress.js'
import { activeAndroidAbi, adb, emulator, findAndroidSdk, pickSimulator, writeLocalProperties, XCODE_AGENT_SETTINGS } from '../lib/toolchains.js'
import { gen } from './gen.js'
import { DEV_ERROR_PORT, createReportFilter, isLogicLogLine, reportBuildFailure } from './dev-error.js'

export { isLogicLogLine }

const ANDROID_AGENT_ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/android-hotreload-agent')

/**
 * Builds and launches one app: on a simulator, an emulator or device, or the web dev server.
 * @param {string} root
 * @param {string} platform
 * @param {{ hot?: boolean }} [options]
 */
export async function run(root, platform, { hot = false } = {}) {
  if (hot && platform === 'web') {
    throw new CliError('The web dev server already hot-reloads; run `geeknative run web`.')
  }
  const projectPlatforms = readApp(root).platforms
  if (platform !== 'all' && !projectPlatforms.includes(/** @type {'ios' | 'android' | 'web'} */ (platform))) {
    if (!['web', 'ios', 'android'].includes(platform)) throw new CliError('Usage: geeknative run <ios|android|web|all> [--hot]')
    throw new CliError(`${platform} is not in this project. contracts/app.json platforms: ${projectPlatforms.join(', ')}.`)
  }
  if (platform === 'all') {
    if (hot) {
      if (projectPlatforms.includes('ios')) assertIosHotReloadSetup(root)
      if (projectPlatforms.includes('android')) assertAndroidHotReloadSetup(root)
    }
    // Loaded lazily so this module and the session do not import each other at startup.
    const { dev } = await import('./dev.js')
    return dev(root, { hot })
  }
  if (!['web', 'ios', 'android'].includes(platform)) {
    throw new CliError('Usage: geeknative run <ios|android|web|all> [--hot]')
  }
  if (hot) {
    if (platform === 'ios') assertIosHotReloadSetup(root)
    if (platform === 'android') assertAndroidHotReloadSetup(root)
  }
  // Regenerate first, so a launch never uses stale code or an old .env (AppSecrets).
  // A launch compiles one native slice. make check does too. make gen still compiles every slice.
  const androidAbi = platform === 'android' ? androidAbiForRun(root) : undefined
  gen(root, { quiet: true, platforms: [platform], active: platform !== 'web', androidAbi })
  // GEEKNATIVE_ENV picks an environment discovered from .env; unset means development.
  const environment = requestedEnvironment(readConfig(root).environments)
  if (environment) log.step('config', `running the ${environment} environment`)
  if (platform === 'web') return runWeb(root, environment)
  if (platform === 'ios') return runIos(root, environment, { hot })
  return runAndroid(root, environment, { hot })
}

/** @param {string} root */
export function assertIosHotReloadSetup(root) {
  const hotSwift = path.join(root, 'apps', 'ios', 'App', 'Core', 'HotReload.swift')
  const pbxproj = path.join(root, 'apps', 'ios', 'App.xcodeproj', 'project.pbxproj')
  const hasPackage = existsSync(pbxproj) && readFileSync(pbxproj, 'utf8').includes('InjectionLite')
  if (!existsSync(hotSwift) || !hasPackage) {
    throw new CliError(
      'This iOS app is not wired for `--hot` yet (missing `apps/ios/App/Core/HotReload.swift` or the `InjectionLite` package in `App.xcodeproj`). Compare against a fresh `geeknative create` template.',
    )
  }
}

/** @param {string} root */
export function assertAndroidHotReloadSetup(root) {
  const gradleFile = path.join(root, 'apps', 'android', 'build.gradle.kts')
  const hasPlugin = existsSync(gradleFile) && readFileSync(gradleFile, 'utf8').includes('dev.thuat.hotreload')
  if (!hasPlugin) {
    throw new CliError(
      'This Android app is not wired for `--hot` yet (missing `dev.thuat.hotreload` in `apps/android/build.gradle.kts`). Compare against a fresh `geeknative create` template.',
    )
  }
}

/** @param {string} root @param {string} [environment] */
export async function runWeb(root, environment) {
  process.exitCode = await runInherit('npm', ['run', 'dev', '--workspace', 'apps/web'], {
    cwd: root,
    // .env is passed along so server code that reads process.env (AppSecrets) works locally.
    env: { ...dotenvForChild(root), ...(environment ? { VITE_APP_ENVIRONMENT: environment } : {}) },
  })
}

/**
 * @param {string} root
 * @param {string} [environment]
 * @param {{ hot?: boolean, background?: boolean }} [options]
 *   `background` starts the watcher and returns `{ stop }` instead of waiting for Ctrl-C.
 *   `run all --hot` uses it so the key loop stays available.
 * @returns {Promise<{ stop: () => void } | void>}
 */
export async function runIos(root, environment, { hot = false, background = false } = {}) {
  const simulator = pickSimulator()
  if (!simulator) throw new CliError('No iPhone simulator found. Run `make doctor`.')
  const { id } = readApp(root)
  const iosDir = realpathSync(path.join(root, 'apps', 'ios'))
  const derivedDataRel = hot ? '.build/DerivedDataHot' : '.build/DerivedData'
  const logFile = path.join(root, '.geeknative', 'logs', hot ? 'ios-hot.log' : 'ios-run.log')
  const logNote = color.dim(`log: ${path.relative(root, logFile)}`)

  if (simulator.state !== 'Booted') {
    log.step('ios', `booting ${simulator.name}…`)
    const booting = createProgress({ phases: [], initial: 'booting the simulator' })
    await captureAsync('xcrun', ['simctl', 'boot', simulator.udid])
    booting.stop()
  }
  await captureAsync('open', ['-a', 'Simulator'])

  log.step('ios', hot ? `building for hot reload… ${logNote}` : `building… ${logNote}`)
  const progress = createProgress({ phases: XCODE_PHASES, initial: 'starting xcodebuild', tool: 'xcodebuild', log: path.relative(root, logFile) })
  const buildArgs = [
    'build',
    '-project',
    'App.xcodeproj',
    '-scheme',
    'App',
    '-destination',
    `id=${simulator.udid}`,
    '-derivedDataPath',
    derivedDataRel,
    ...(hot
      ? [
          'OTHER_LDFLAGS=$(inherited) -ObjC -Xlinker -interposable',
          'EMIT_FRONTEND_COMMAND_LINES=YES',
          'COMPILATION_CACHE_ENABLE_CACHING=NO',
        ]
      : []),
    ...(environment ? [`APP_ENVIRONMENT=${environment}`] : []),
    ...XCODE_AGENT_SETTINGS,
  ]
  const build = await runLogged('xcodebuild', buildArgs, { cwd: iosDir, logFile, onLine: progress.onLine })
  progress.stop()
  if (build.code !== 0) {
    await reportBuildFailure(logFile)
    throw new CliError(`Build failed. Run \`make check-ios\` for details (log: ${path.relative(root, logFile)}).`)
  }

  const app = path.join(iosDir, derivedDataRel, 'Build', 'Products', 'Debug-iphonesimulator', 'App.app')
  if ((await captureAsync('xcrun', ['simctl', 'install', simulator.udid, app])) === null) {
    throw new CliError('Could not install the app on the simulator.')
  }

  if (!hot) {
    log.ok(
      'ios',
      background
        ? `running on ${simulator.name} (${simulator.runtime}). App logs stream in this terminal.`
        : `running on ${simulator.name} (${simulator.runtime}). Streaming app logs. Ctrl-C stops the app.`,
    )
    return streamIosConsole({ udid: simulator.udid, bundleId: id, background })
  }

  const buildLog = latestXcactivityLog(path.join(iosDir, derivedDataRel, 'Logs', 'Build'))
  const simTmpDir = path.join(os.homedir(), 'Library', 'Developer', 'CoreSimulator', 'Devices', simulator.udid, 'data', 'tmp')
  const simHotLog = path.join(simTmpDir, 'geeknative-hot.log')
  mkdirSync(simTmpDir, { recursive: true })
  rmSync(simHotLog, { force: true })

  const launched = await captureAsyncWithEnv(
    'xcrun',
    [
      'simctl',
      'launch',
      '--terminate-running-process',
      '--stdout=/tmp/geeknative-hot.log',
      '--stderr=/tmp/geeknative-hot.log',
      simulator.udid,
      id,
      ...(buildLog ? ['-HotReloadingBuildLogsDir', buildLog] : []),
    ],
    {
      cwd: iosDir,
      env: {
        SIMCTL_CHILD_GEEKNATIVE_HOT_RELOAD: '1',
        SIMCTL_CHILD_INJECTION_DIRECTORIES: path.join(iosDir, 'App'),
        SIMCTL_CHILD_RUST_BACKTRACE: '1',
      },
    },
  )
  if (launched === null) throw new CliError(`Could not launch ${id}.`)

  const hotSession = {
    iosDir,
    appDir: path.join(iosDir, 'App'),
    derivedDataRel,
    logFile,
    buildArgs,
    app,
    simulator,
    id,
    simHotLog,
    signals: !background,
  }
  if (!background) {
    await runIosHotSession(hotSession)
    return
  }
  return new Promise((resolve, reject) => {
    runIosHotSession({ ...hotSession, onReady: (stop) => resolve({ stop }) }).catch(reject)
  })
}

/**
 * @param {string} root
 * @param {string} [environment]
 * @param {{ hot?: boolean, background?: boolean }} [options]
 *   `background` starts the watcher and returns `{ stop }` instead of waiting for Ctrl-C.
 * @returns {Promise<{ stop: () => void } | void>}
 */
export async function runAndroid(root, environment, { hot = false, background = false } = {}) {
  const sdk = findAndroidSdk(root)
  if (!sdk) throw new CliError('Android SDK not found. Run `make doctor`.')
  writeLocalProperties(root, sdk)
  const { id } = readApp(root)
  const adbPath = adb(sdk)
  const androidDir = path.join(root, 'apps', 'android')
  const markerFile = path.join(androidDir, '.hotreload', 'enabled')

  if (!hot) {
    // Ensure a leftover marker from a killed `--hot` session never leaks into a normal build.
    rmSync(markerFile, { force: true })
  }

  if (!connectedDevice(adbPath)) {
    const avds = (capture(emulator(sdk), ['-list-avds']) ?? '').split('\n').filter(Boolean)
    if (!avds.length) {
      throw new CliError(
        'No device or emulator. Connect a device with USB debugging on, or create an emulator in Android Studio (Device Manager), then rerun.',
      )
    }
    log.step('android', `starting emulator ${avds[0]}…`)
    const booting = createProgress({ phases: [], initial: 'waiting for the emulator' })
    spawn(emulator(sdk), ['-avd', avds[0]], { detached: true, stdio: 'ignore' }).unref()
    await captureAsync(adbPath, ['wait-for-device'], { timeout: 180_000 })
    for (let i = 0; i < 90; i++) {
      if ((await captureAsync(adbPath, ['shell', 'getprop', 'sys.boot_completed'])) === '1') break
      await sleep(2000)
    }
    booting.stop()
  }

  if (!hot) {
    const logFile = path.join(root, '.geeknative', 'logs', 'android-run.log')
    log.step('android', `building and installing… ${color.dim(`log: ${path.relative(root, logFile)}`)}`)
    const progress = createProgress({ phases: GRADLE_PHASES, initial: 'starting gradle', tool: 'gradle', log: path.relative(root, logFile) })
    const install = await runLogged('./gradlew', [':app:installDebug', '--console=plain', ...(environment ? [`-PappEnvironment=${environment}`] : [])], {
      cwd: androidDir,
      logFile,
      onLine: progress.onLine,
    })
    progress.stop()
    if (install.code !== 0) {
      await reportBuildFailure(logFile)
      throw new CliError(`Install failed. Run \`make check-android\` for details (log: ${path.relative(root, logFile)}).`)
    }
    // -W waits until the app has drawn its first frame, so "running" means it's on screen.
    const launch = await captureAsync(adbPath, ['shell', 'am', 'start', '-W', '-n', `${id}/app.MainActivity`], { timeout: 120_000 })
    if (launch === null || /Error|Status: (?!ok)/.test(launch)) throw new CliError(`Could not launch ${id}.${launch ? `\n${launch}` : ''}`)
    const shown = launch.match(/TotalTime: (\d+)/)?.[1]
    const shownText = shown ? ` (on screen after ${(Number(shown) / 1000).toFixed(1)}s)` : ''
    log.ok(
      'android',
      background
        ? `running ${id}${shownText}. Logic errors stream in this terminal.`
        : `running ${id}${shownText}. Streaming logic errors. Ctrl-C stops the app.`,
    )
    const logs = await followAndroidLogicLogs(adbPath, id, { prefix: background ? 'android  ' : '' })
    if (background) return logs
    await untilSignal(logs.stop)
    return
  }

  const serial = firstConnectedSerial(adbPath)
  if (!serial) throw new CliError('No connected Android device or emulator found.')
  const sdkInt = Number(await captureAsync(adbPath, ['-s', serial, 'shell', 'getprop', 'ro.build.version.sdk']))
  if (Number.isFinite(sdkInt) && sdkInt > 0 && sdkInt < 26) {
    throw new CliError(`Android hot reload requires API 26 (Android 8.0) or newer; ${serial} is on API ${sdkInt}.`)
  }

  const agentDir = materializeAndroidAgent(path.join(androidDir, '.hotreload', 'agent'))
  const javaHome = findHotReloadJavaHome()
  mkdirSync(path.dirname(markerFile), { recursive: true })
  writeFileSync(markerFile, '1\n')
  /** @type {import('node:child_process').ChildProcess | null} */
  let hotChild = null
  const cleanupMarker = () => rmSync(markerFile, { force: true })
  /** @param {NodeJS.Signals} sig */
  const onSignal = (sig) => {
    cleanupMarker()
    if (hotChild && !hotChild.killed) {
      try {
        hotChild.kill(sig)
      } catch {
        // already exited
      }
    }
  }
  if (!background) {
    process.on('SIGINT', onSignal)
    process.on('SIGTERM', onSignal)
  }
  process.once('exit', cleanupMarker)

  let ready = false
  try {
    log.step('android', 'building and installing for hot reload…')
    const logFile = path.join(root, '.geeknative', 'logs', 'android-hot.log')
    const progress = createProgress({
      phases: [...GRADLE_PHASES, { match: /^hotReloadInstallCli: downloading\b/, phase: 'downloading hot-reload CLI' }],
    })
    const install = await runLogged(
      './gradlew',
      ['-PhotReload=true', 'hotReloadInstallCli', ':app:installDebug', '--console=plain', ...(environment ? [`-PappEnvironment=${environment}`] : [])],
      {
        cwd: androidDir,
        logFile,
        env: { ANDROID_HOME: sdk, ...(javaHome ? { JAVA_HOME: javaHome } : {}) },
        onLine: progress.onLine,
      },
    )
    progress.stop()
    if (install.code !== 0) {
      await reportBuildFailure(logFile)
      throw new CliError(`Install failed. Run \`make check-android\` for details (log: ${path.relative(root, logFile)}).`)
    }

    const launch = await captureAsync(adbPath, ['-s', serial, 'shell', 'am', 'start', '-W', '-n', `${id}/app.MainActivity`], { timeout: 120_000 })
    if (launch === null || /Error|Status: (?!ok)/.test(launch)) throw new CliError(`Could not launch ${id}.${launch ? `\n${launch}` : ''}`)

    log.ok('android', `starting Compose hot reload for ${id} on ${serial}; edit Kotlin files in apps/android/app/src/main, ${background ? 'q quits the session' : 'Ctrl-C to stop'}`)
    const hotSession = {
      root,
      id,
      serial,
      adbPath,
      androidDir,
      agentDir,
      javaHome,
      sdk,
      environment,
      signals: !background,
      setChild: (child) => {
        hotChild = child
      },
    }
    if (!background) {
      const code = await runAndroidHotSession(hotSession)
      // Ctrl-C exits with 130 (SIGINT) or 143 (SIGTERM), which is a normal session stop.
      if (code !== 0 && code !== 130 && code !== 143) process.exitCode = code
      return
    }
    return await new Promise((resolve, reject) => {
      runAndroidHotSession({
        ...hotSession,
        onReady: (stop) => {
          ready = true
          resolve({
            stop: () => {
              stop()
              cleanupMarker()
            },
          })
        },
      }).then(
        (code) => {
          if (!ready) reject(new CliError(`Android hot reload exited (${code}) before it was ready.`))
        },
        (error) => {
          if (!ready) reject(error)
        },
      )
    })
  } catch (error) {
    if (background && !ready) cleanupMarker()
    throw error
  } finally {
    if (!background) {
      process.off('SIGINT', onSignal)
      process.off('SIGTERM', onSignal)
      process.off('exit', cleanupMarker)
      cleanupMarker()
    }
  }
}

/**
 * True when a `./hotreload` line means the edit cannot be applied in the running process.
 * Body-only reloads ("reloaded N class") stay in process.
 * @param {string} line
 */
export function classifyAndroidHotReloadLine(line) {
  return /incompatible change:|until the next full rebuild|agent socket timed out|device error:/i.test(line)
}

/**
 * True when an iOS path or InjectionLite log line needs an incremental rebuild and relaunch.
 * Edits under AppTests and AppUITests stay out of the hot session.
 * @param {string} hint a relative path or a log line
 */
export function iosHotReloadNeedsRebuild(hint) {
  const text = hint.replaceAll('\\', '/')
  if (/(^|\/)AppTests(\/|$)|(^|\/)AppUITests(\/|$)/.test(text)) return false
  if (text.includes('Valid object path not found')) return true
  return text.endsWith('.xcstrings') || text.includes('.xcassets') || text.endsWith('Info.plist')
}

/**
 * @param {{
 *   iosDir: string,
 *   appDir: string,
 *   derivedDataRel: string,
 *   logFile: string,
 *   buildArgs: string[],
 *   app: string,
 *   simulator: { udid: string, name: string, runtime: string },
 *   id: string,
 *   simHotLog: string,
 *   signals?: boolean,
 *   onReady?: (stop: () => void) => void,
 * }} session
 */
async function runIosHotSession(session) {
  const { appDir, simulator, simHotLog, signals = true, onReady } = session
  await primeIosHotReload(appDir, simHotLog)
  log.ok('ios', `hot reload active on ${simulator.name} (${simulator.runtime}); edit SwiftUI views in apps/ios/App, ${signals ? 'Ctrl-C to stop' : 'q quits the session'}`)

  let stopped = false
  let rebuilding = false
  let queued = false
  /** @type {import('node:fs').FSWatcher | null} */
  let watcher = null
  const stop = () => {
    stopped = true
  }
  if (signals) {
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
  }
  onReady?.(stop)

  const requestRebuild = () => {
    if (stopped) return
    if (rebuilding) {
      queued = true
      return
    }
    rebuilding = true
    void (async () => {
      try {
        do {
          queued = false
          await rebuildIosHotApp(session)
        } while (queued && !stopped)
      } finally {
        rebuilding = false
      }
    })()
  }
  const schedule = debounce(() => requestRebuild(), 600)

  if (existsSync(appDir)) {
    try {
      watcher = watch(appDir, { recursive: true }, (_event, filename) => {
        if (iosHotReloadNeedsRebuild(String(filename ?? ''))) schedule()
      })
    } catch {
      watcher = null
    }
  }

  let offset = existsSync(simHotLog) ? readFileSync(simHotLog).length : 0
  let remainder = ''
  const keep = createReportFilter()
  while (!stopped) {
    if (existsSync(simHotLog)) {
      const buf = readFileSync(simHotLog)
      if (buf.length < offset) offset = 0
      if (buf.length > offset) {
        const chunk = buf.subarray(offset).toString('utf8')
        offset = buf.length
        const parts = (remainder + chunk).split('\n')
        remainder = parts.pop() ?? ''
        for (const line of parts) {
          if (line.includes('🔥')) log.detail(line.trim())
          if (keep(line)) process.stdout.write(`${line}\n`)
          if (iosHotReloadNeedsRebuild(line)) schedule()
        }
      }
    }
    await sleep(250)
  }
  watcher?.close()
  if (signals) {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

/**
 * @param {{ appDir: string, simHotLog: string }} session
 */
async function primeIosHotReload(appDir, simHotLog) {
  // The marker lives inside the watched App directory so InjectionLite's first FSEvent
  // batch initializes eventsStart before the user's first save.
  await waitForLogPattern(simHotLog, /Watching for source changes/, 10_000)
  const prime = path.join(appDir, '.hotreload-prime')
  writeFileSync(prime, `${Date.now()}\n`)
  await waitForLogPattern(simHotLog, /Setting derivedLog:|Received objectsBase:/, 5_000)
  rmSync(prime, { force: true })
}

/**
 * @param {{
 *   iosDir: string,
 *   appDir: string,
 *   derivedDataRel: string,
 *   logFile: string,
 *   buildArgs: string[],
 *   app: string,
 *   simulator: { udid: string },
 *   id: string,
 *   simHotLog: string,
 * }} session
 */
async function rebuildIosHotApp(session) {
  const { iosDir, appDir, derivedDataRel, logFile, buildArgs, app, simulator, id, simHotLog } = session
  log.step('ios', 'resource or new file change; rebuilding and relaunching…')
  const progress = createProgress({ phases: XCODE_PHASES })
  const build = await runLogged('xcodebuild', buildArgs, { cwd: iosDir, logFile, onLine: progress.onLine })
  progress.stop()
  if (build.code !== 0) {
    await reportBuildFailure(logFile)
    log.step('ios', 'rebuild failed; hot reload keeps the previous app')
    return
  }
  if ((await captureAsync('xcrun', ['simctl', 'install', simulator.udid, app])) === null) {
    log.step('ios', 'could not reinstall the app; hot reload keeps the previous build')
    return
  }
  const buildLog = latestXcactivityLog(path.join(iosDir, derivedDataRel, 'Logs', 'Build'))
  rmSync(simHotLog, { force: true })
  const launched = await captureAsyncWithEnv(
    'xcrun',
    [
      'simctl',
      'launch',
      '--terminate-running-process',
      '--stdout=/tmp/geeknative-hot.log',
      '--stderr=/tmp/geeknative-hot.log',
      simulator.udid,
      id,
      ...(buildLog ? ['-HotReloadingBuildLogsDir', buildLog] : []),
    ],
    {
      cwd: iosDir,
      env: {
        SIMCTL_CHILD_GEEKNATIVE_HOT_RELOAD: '1',
        SIMCTL_CHILD_INJECTION_DIRECTORIES: appDir,
        SIMCTL_CHILD_RUST_BACKTRACE: '1',
      },
    },
  )
  if (launched === null) {
    log.step('ios', `could not relaunch ${id}; hot reload keeps watching`)
    return
  }
  await primeIosHotReload(appDir, simHotLog)
  log.ok('ios', 'hot reload reattached')
}

/**
 * @param {{
 *   root: string,
 *   id: string,
 *   serial: string,
 *   adbPath: string,
 *   androidDir: string,
 *   agentDir: string,
 *   javaHome: string | null,
 *   sdk: string,
 *   environment: string | undefined,
 *   signals?: boolean,
 *   onReady?: (stop: () => void) => void,
 *   setChild: (child: import('node:child_process').ChildProcess | null) => void,
 * }} session
 * @returns {Promise<number>}
 */
function runAndroidHotSession(session) {
  const { root, id, serial, adbPath, androidDir, agentDir, javaHome, sdk, environment, signals = true, onReady, setChild } = session
  const hotArgs = [
    'run',
    '--progress',
    '--package',
    id,
    '--serial',
    serial,
    '--adb',
    adbPath,
    '--agent-so-dir',
    agentDir,
    ...(javaHome ? ['--java-home', javaHome] : []),
  ]
  const env = {
    ...process.env,
    ANDROID_HOME: sdk,
    ...(javaHome ? { JAVA_HOME: javaHome, PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${process.env.PATH ?? ''}` } : {}),
  }

  return new Promise((resolve) => {
    let stopped = false
    /** @type {{ stop: () => void, close: () => void } | null} */
    let logs = null
    const attachLogs = () => {
      void followAndroidLogicLogs(adbPath, id).then((handle) => {
        if (stopped) handle.close()
        else logs = handle
      })
    }
    attachLogs()
    let reinstalling = false
    let queued = false
    /** @type {import('node:child_process').ChildProcess | null} */
    let child = null
    /** @type {import('node:fs').FSWatcher[]} */
    const watchers = []

    /** @type {() => void} */
    let onStop = () => {}
    const finish = (code) => {
      if (stopped) return
      stopped = true
      process.off('SIGINT', onStop)
      process.off('SIGTERM', onStop)
      for (const watcher of watchers) watcher.close()
      resolve(code)
    }

    const killChild = () => {
      if (child && child.exitCode === null && !child.killed) {
        try {
          child.kill('SIGTERM')
        } catch {
          // already exited
        }
      }
    }

    /** @param {import('node:child_process').ChildProcess} next */
    const waitForClose = (next) =>
      new Promise((done) => {
        if (next.exitCode !== null || next.signalCode) done(undefined)
        else next.once('close', () => done(undefined))
      })

    const attachChild = () => {
      let pending = ''
      child = spawn('./hotreload', hotArgs, { cwd: androidDir, env, stdio: ['inherit', 'pipe', 'pipe'] })
      setChild(child)
      /** @param {Buffer} chunk */
      const onChunk = (chunk) => {
        const text = chunk.toString()
        process.stdout.write(text)
        pending += text
        const parts = pending.split(/\r?\n/)
        pending = parts.pop() ?? ''
        for (const line of parts) {
          if (classifyAndroidHotReloadLine(line)) requestReinstall()
        }
      }
      child.stdout?.on('data', onChunk)
      child.stderr?.on('data', onChunk)
      child.on('error', () => {
        if (!stopped && !reinstalling) finish(127)
      })
      child.on('close', (code) => {
        if (reinstalling || stopped) return
        finish(code ?? 0)
      })
    }

    const reinstall = async () => {
      log.step('android', 'structural or resource change; reinstalling app and reattaching hot reload…')
      const previous = child
      killChild()
      if (previous) await waitForClose(previous)
      const logFile = path.join(root, '.geeknative', 'logs', 'android-hot.log')
      const progress = createProgress({ phases: GRADLE_PHASES })
      const install = await runLogged(
        './gradlew',
        ['-PhotReload=true', ':app:installDebug', '--console=plain', ...(environment ? [`-PappEnvironment=${environment}`] : [])],
        {
          cwd: androidDir,
          logFile,
          env: { ANDROID_HOME: sdk, ...(javaHome ? { JAVA_HOME: javaHome } : {}) },
          onLine: progress.onLine,
        },
      )
      progress.stop()
      if (install.code !== 0) {
        await reportBuildFailure(logFile)
        log.step('android', `reinstall failed; hot reload keeps watching the previous build (log: ${path.relative(root, logFile)})`)
      } else {
        const launch = await captureAsync(adbPath, ['-s', serial, 'shell', 'am', 'start', '-W', '-n', `${id}/app.MainActivity`], { timeout: 120_000 })
        if (launch === null || /Error|Status: (?!ok)/.test(launch)) {
          log.step('android', `could not relaunch ${id}; hot reload keeps watching`)
        } else {
          logs?.close()
          logs = null
          attachLogs()
          log.ok('android', 'hot reload reattached')
        }
      }
      if (!stopped) attachChild()
    }

    const requestReinstall = () => {
      if (stopped) return
      if (reinstalling) {
        queued = true
        return
      }
      reinstalling = true
      void (async () => {
        try {
          do {
            queued = false
            await reinstall()
          } while (queued && !stopped)
        } finally {
          reinstalling = false
        }
      })()
    }
    const schedule = debounce(() => requestReinstall(), 600)

    for (const target of [path.join(androidDir, 'app', 'src', 'main', 'res'), path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml')]) {
      if (!existsSync(target)) continue
      try {
        watchers.push(watch(target, { recursive: statSync(target).isDirectory() }, () => schedule()))
      } catch {
        // Watching is best-effort; the JVMTI outcome path still reinstalls structural edits.
      }
    }

    onStop = () => {
      logs?.stop()
      killChild()
      finish(130)
    }
    if (signals) {
      process.on('SIGINT', onStop)
      process.on('SIGTERM', onStop)
    }
    onReady?.(onStop)
    attachChild()  })
}

/** @param {() => void} fn @param {number} ms */
function debounce(fn, ms) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  return () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(fn, ms)
  }
}

/**
 * Launches the iOS app and keeps its stdout and stderr.
 * Foreground waits until the app exits. Background returns a stop handle for `run all`.
 * @param {{ udid: string, bundleId: string, background: boolean }} options
 * @returns {Promise<{ stop: () => void } | void>}
 */
function streamIosConsole({ udid, bundleId, background }) {
  const child = spawn(
    'xcrun',
    ['simctl', 'launch', '--console', '--terminate-running-process', udid, bundleId],
    {
      stdio: background ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      env: { ...process.env, SIMCTL_CHILD_RUST_BACKTRACE: '1' },
    },
  )
  const stop = () => {
    if (child.exitCode === null && !child.killed) {
      try {
        child.kill('SIGTERM')
      } catch {
        // already exited
      }
    }
  }
  if (!background) {
    return new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('close', () => resolve())
    })
  }
  const write = prefixedLines('ios  ')
  child.stdout?.on('data', write)
  child.stderr?.on('data', write)
  child.on('error', (error) => log.fail('ios', error.message))
  return Promise.resolve({ stop })
}

/**
 * Follows one app's logcat and prints logic failures and Android fatals.
 * @param {string} adbPath
 * @param {string} appId
 * @param {{ prefix?: string }} [options]
 * @returns {Promise<{ stop: () => void, close: () => void }>}
 */
async function followAndroidLogicLogs(adbPath, appId, { prefix = '' } = {}) {
  const pidOut = await captureAsync(adbPath, ['shell', 'pidof', appId])
  const pid = pidOut?.trim().split(/\s+/).find(Boolean)
  if (!pid) {
    log.warn('android', 'could not read the app process, so logic errors stay in Logcat')
    return { stop() {}, close() {} }
  }
  const serial = firstConnectedSerial(adbPath)
  if (serial) await forwardDevErrorPort(adbPath, serial)
  const child = spawn(adbPath, ['logcat', `--pid=${pid}`, '-v', 'brief'], { stdio: ['ignore', 'pipe', 'pipe'] })
  const write = filteredLines(prefix)
  child.stdout?.on('data', write)
  child.stderr?.on('data', write)
  const close = () => {
    if (child.exitCode === null && !child.killed) {
      try {
        child.kill('SIGTERM')
      } catch {
        // already exited
      }
    }
  }
  return {
    close,
    stop() {
      close()
      if (serial) void clearDevErrorPort(adbPath, serial)
      spawn(adbPath, ['shell', 'am', 'force-stop', appId], { stdio: 'ignore' }).unref()
    },
  }
}

/** @param {() => void} stop */
function untilSignal(stop) {
  return new Promise((resolve) => {
    const finish = () => {
      process.off('SIGINT', finish)
      process.off('SIGTERM', finish)
      stop()
      resolve(undefined)
    }
    process.on('SIGINT', finish)
    process.on('SIGTERM', finish)
  })
}

/** @param {string} prefix */
function prefixedLines(prefix) {
  let pending = ''
  return (/** @type {Buffer} */ chunk) => {
    pending += chunk.toString()
    const parts = pending.split('\n')
    pending = parts.pop() ?? ''
    for (const line of parts) process.stdout.write(`${prefix}${line}\n`)
  }
}

/** @param {string} prefix */
function filteredLines(prefix) {
  let pending = ''
  const keep = createReportFilter()
  return (/** @type {Buffer} */ chunk) => {
    pending += chunk.toString()
    const parts = pending.split('\n')
    pending = parts.pop() ?? ''
    for (const line of parts) {
      if (keep(line)) process.stdout.write(`${prefix}${line}\n`)
    }
  }
}

/** @param {string} adbPath @param {string} serial */
function forwardDevErrorPort(adbPath, serial) {
  return captureAsync(adbPath, ['-s', serial, 'reverse', `tcp:${DEV_ERROR_PORT}`, `tcp:${DEV_ERROR_PORT}`])
}

/** @param {string} adbPath @param {string} serial */
function clearDevErrorPort(adbPath, serial) {
  return captureAsync(adbPath, ['-s', serial, 'reverse', '--remove', `tcp:${DEV_ERROR_PORT}`])
}

/** @param {string} root */
export function androidAbiForRun(root) {
  const sdk = findAndroidSdk(root)
  if (!sdk) throw new CliError('Android SDK not found. Run `make doctor`.')
  return activeAndroidAbi(sdk)
}

/** @param {string} adbPath */
function connectedDevice(adbPath) {
  return firstConnectedSerial(adbPath) !== null
}

/** @param {string} adbPath */
function firstConnectedSerial(adbPath) {
  const out = capture(adbPath, ['devices']) ?? ''
  for (const line of out.split('\n').slice(1)) {
    const match = line.match(/^(\S+)\tdevice$/)
    if (match) return match[1]
  }
  return null
}

/**
 * Unpacks the bundled 16KB-page-size-aligned `libhotreload_agent.so` binaries so both 4KB and
 * Android 15+ 16KB (`ps16k`) emulators/devices can attach the JVMTI agent without NDK installed.
 * @param {string} destDir
 */
export function materializeAndroidAgent(destDir) {
  for (const abi of ['arm64-v8a', 'x86_64']) {
    const gzFile = path.join(ANDROID_AGENT_ASSETS, `${abi}.so.gz`)
    const outFile = path.join(destDir, abi, 'libhotreload_agent.so')
    if (existsSync(outFile)) continue
    mkdirSync(path.dirname(outFile), { recursive: true })
    writeFileSync(outFile, gunzipSync(readFileSync(gzFile)))
    chmodSync(outFile, 0o755)
  }
  return destDir
}

/**
 * `dev.thuat.hotreload`'s CLI requires JDK 17..26. If the active `JAVA_HOME` / `java` is missing
 * or outside that range, fall back to macOS `java_home` or Gradle's downloaded toolchains.
 * @returns {string | null}
 */
function findHotReloadJavaHome() {
  if (process.env.JAVA_HOME && isSupportedHotReloadJdk(process.env.JAVA_HOME)) {
    return process.env.JAVA_HOME
  }
  const macJdk = capture('/usr/libexec/java_home', ['-v', '21']) ?? capture('/usr/libexec/java_home', ['-v', '17+'])
  if (macJdk && isSupportedHotReloadJdk(macJdk)) return macJdk

  const gradleJdks = path.join(os.homedir(), '.gradle', 'jdks')
  if (existsSync(gradleJdks)) {
    for (const entry of readdirSync(gradleJdks)) {
      const base = path.join(gradleJdks, entry)
      for (const candidate of [base, path.join(base, 'Contents', 'Home')]) {
        if (isSupportedHotReloadJdk(candidate)) return candidate
      }
    }
  }
  return null
}

/** @param {string} javaHome */
function isSupportedHotReloadJdk(javaHome) {
  const javaBin = path.join(javaHome, 'bin', 'java')
  if (!existsSync(javaBin)) return false
  const probe = spawnSyncVersion(javaBin)
  const major = Number(probe?.match(/version "(\d+)/)?.[1])
  return Number.isFinite(major) && major >= 17 && major <= 26
}

/** @param {string} javaBin */
function spawnSyncVersion(javaBin) {
  const out = capture('sh', ['-c', `"$1" -version 2>&1`, '--', javaBin])
  return out
}

/** @param {string} logsDir */
function latestXcactivityLog(logsDir) {
  if (!existsSync(logsDir)) return null
  const logs = readdirSync(logsDir)
    .filter((name) => name.endsWith('.xcactivitylog'))
    .map((name) => {
      const full = path.join(logsDir, name)
      return { full, mtimeMs: statSync(full).mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
  return logs[0]?.full ?? null
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string> }} options
 * @returns {Promise<string | null>}
 */
function captureAsyncWithEnv(cmd, args, { cwd, env }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let stdout = ''
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.on('error', () => resolve(null))
    child.on('close', (code) => resolve(code === 0 ? stdout.trim() : null))
  })
}

/**
 * @param {string} file
 * @param {RegExp} pattern
 * @param {number} timeoutMs
 */
async function waitForLogPattern(file, pattern, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(file) && pattern.test(readFileSync(file, 'utf8'))) return true
    await sleep(100)
  }
  return false
}

/** @param {number} ms */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
