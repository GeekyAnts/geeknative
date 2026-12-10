// @ts-check
import { spawn } from 'node:child_process'
import path from 'node:path'
import { readApp } from '../codegen/app.js'
import { readConfig } from '../codegen/config.js'
import { dotenvForChild, requestedEnvironment } from '../lib/env.js'
import { capture, captureAsync, runInherit, runLogged } from '../lib/exec.js'
import { CliError, log } from '../lib/log.js'
import { createProgress, GRADLE_PHASES, XCODE_PHASES } from '../lib/progress.js'
import { adb, emulator, findAndroidSdk, pickSimulator, writeLocalProperties } from '../lib/toolchains.js'
import { gen } from './gen.js'

/**
 * Builds and launches one app: on a simulator, an emulator or device, or the web dev server.
 * @param {string} root
 * @param {string} platform
 */
export async function run(root, platform) {
  const projectPlatforms = readApp(root).platforms
  if (platform !== 'all' && !projectPlatforms.includes(/** @type {'ios' | 'android' | 'web'} */ (platform))) {
    if (!['web', 'ios', 'android'].includes(platform)) throw new CliError('Usage: geeknative run <ios|android|web|all>')
    throw new CliError(`${platform} is not in this project. contracts/app.json platforms: ${projectPlatforms.join(', ')}.`)
  }
  if (platform === 'all') {
    // Loaded lazily so this module and the session do not import each other at startup.
    const { dev } = await import('./dev.js')
    return dev(root)
  }
  if (!['web', 'ios', 'android'].includes(platform)) throw new CliError('Usage: geeknative run <ios|android|web|all>')
  // Regenerate first, so a launch never uses stale code or an old .env (AppSecrets).
  gen(root, { quiet: true, platforms: [platform] })
  // GEEKNATIVE_ENV picks the environment from contracts/config.json; unset means development.
  const environment = requestedEnvironment(readConfig(root).environments)
  if (environment) log.step('config', `running the ${environment} environment`)
  if (platform === 'web') return runWeb(root, environment)
  if (platform === 'ios') return runIos(root, environment)
  return runAndroid(root, environment)
}

/** @param {string} root @param {string} [environment] */
export async function runWeb(root, environment) {
  process.exitCode = await runInherit('npm', ['run', 'dev', '--workspace', 'apps/web'], {
    cwd: root,
    // .env is passed along so server code that reads process.env (AppSecrets) works locally.
    env: { ...dotenvForChild(root), ...(environment ? { VITE_APP_ENVIRONMENT: environment } : {}) },
  })
}

/** @param {string} root @param {string} [environment] */
export async function runIos(root, environment) {
  const simulator = pickSimulator()
  if (!simulator) throw new CliError('No iPhone simulator found. Run `make doctor`.')
  const { id } = readApp(root)
  const logFile = path.join(root, '.geeknative', 'logs', 'ios-run.log')

  if (simulator.state !== 'Booted') {
    log.step('ios', `booting ${simulator.name}…`)
    await captureAsync('xcrun', ['simctl', 'boot', simulator.udid])
  }
  await captureAsync('open', ['-a', 'Simulator'])

  log.step('ios', 'building…')
  const progress = createProgress({ phases: XCODE_PHASES })
  const build = await runLogged(
    'xcodebuild',
    ['build', '-project', 'App.xcodeproj', '-scheme', 'App', '-destination', `id=${simulator.udid}`, '-derivedDataPath', '.build/DerivedData', ...(environment ? [`APP_ENVIRONMENT=${environment}`] : [])],
    { cwd: path.join(root, 'apps', 'ios'), logFile, onLine: progress.onLine },
  )
  progress.stop()
  if (build.code !== 0) throw new CliError(`Build failed. Run \`make check-ios\` for details (log: ${path.relative(root, logFile)}).`)

  const app = path.join(root, 'apps', 'ios', '.build', 'DerivedData', 'Build', 'Products', 'Debug-iphonesimulator', 'App.app')
  if ((await captureAsync('xcrun', ['simctl', 'install', simulator.udid, app])) === null) throw new CliError('Could not install the app on the simulator.')
  if ((await captureAsync('xcrun', ['simctl', 'launch', simulator.udid, id])) === null) throw new CliError(`Could not launch ${id}.`)
  log.ok('ios', `running on ${simulator.name} (${simulator.runtime})`)
}

/** @param {string} root @param {string} [environment] */
export async function runAndroid(root, environment) {
  const sdk = findAndroidSdk(root)
  if (!sdk) throw new CliError('Android SDK not found. Run `make doctor`.')
  writeLocalProperties(root, sdk)
  const { id } = readApp(root)
  const adbPath = adb(sdk)

  if (!connectedDevice(adbPath)) {
    const avds = (capture(emulator(sdk), ['-list-avds']) ?? '').split('\n').filter(Boolean)
    if (!avds.length) {
      throw new CliError(
        'No device or emulator. Connect a device with USB debugging on, or create an emulator in Android Studio (Device Manager), then rerun.',
      )
    }
    log.step('android', `starting emulator ${avds[0]}…`)
    spawn(emulator(sdk), ['-avd', avds[0]], { detached: true, stdio: 'ignore' }).unref()
    await captureAsync(adbPath, ['wait-for-device'], { timeout: 180_000 })
    for (let i = 0; i < 90; i++) {
      if ((await captureAsync(adbPath, ['shell', 'getprop', 'sys.boot_completed'])) === '1') break
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  }

  log.step('android', 'building and installing…')
  const logFile = path.join(root, '.geeknative', 'logs', 'android-run.log')
  const progress = createProgress({ phases: GRADLE_PHASES })
  const install = await runLogged('./gradlew', [':app:installDebug', '--console=plain', ...(environment ? [`-PappEnvironment=${environment}`] : [])], {
    cwd: path.join(root, 'apps', 'android'),
    logFile,
    onLine: progress.onLine,
  })
  progress.stop()
  if (install.code !== 0) throw new CliError(`Install failed. Run \`make check-android\` for details (log: ${path.relative(root, logFile)}).`)
  // -W waits until the app has drawn its first frame, so "running" means it's on screen.
  const launch = await captureAsync(adbPath, ['shell', 'am', 'start', '-W', '-n', `${id}/app.MainActivity`], { timeout: 120_000 })
  if (launch === null || /Error|Status: (?!ok)/.test(launch)) throw new CliError(`Could not launch ${id}.${launch ? `\n${launch}` : ''}`)
  const shown = launch.match(/TotalTime: (\d+)/)?.[1]
  log.ok('android', `running ${id}${shown ? ` (on screen after ${(Number(shown) / 1000).toFixed(1)}s)` : ''}`)
}

/** @param {string} adbPath */
function connectedDevice(adbPath) {
  const out = capture(adbPath, ['devices']) ?? ''
  return out.split('\n').slice(1).some((line) => /\tdevice$/.test(line))
}
