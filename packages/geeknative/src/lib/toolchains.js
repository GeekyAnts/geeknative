// @ts-check
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { capture } from './exec.js'
import { ANDROID_ABIS } from '../logic/build.js'

/** Android API level the app compiles against (apps/android/app/build.gradle.kts). */
export const ANDROID_COMPILE_SDK = 37

// ---------- Android ----------

/** @param {string} root */
function localPropertiesPath(root) {
  return path.join(root, 'apps', 'android', 'local.properties')
}

/**
 * Finds an Android SDK: local.properties, then ANDROID_HOME / ANDROID_SDK_ROOT, then common install locations.
 * @param {string} root
 * @returns {string | null}
 */
export function findAndroidSdk(root) {
  const local = localPropertiesPath(root)
  if (existsSync(local)) {
    const match = readFileSync(local, 'utf8').match(/^sdk\.dir=(.+)$/m)
    if (match && existsSync(match[1].trim())) return match[1].trim()
  }
  const home = os.homedir()
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(home, 'Library', 'Android', 'sdk'),
    '/opt/homebrew/share/android-commandlinetools',
    '/usr/local/share/android-commandlinetools',
    path.join(home, 'Android', 'Sdk'),
  ]
  for (const candidate of candidates) {
    if (candidate && existsSync(path.join(candidate, 'platform-tools'))) return candidate
    if (candidate && existsSync(path.join(candidate, 'platforms'))) return candidate
  }
  return null
}

/**
 * Points Gradle at the SDK. local.properties is machine-specific and git-ignored.
 * @param {string} root
 * @param {string} sdk
 */
export function writeLocalProperties(root, sdk) {
  writeFileSync(localPropertiesPath(root), `sdk.dir=${sdk}\n`)
}

/** @param {string} sdk */
export function hasCompilePlatform(sdk) {
  const platforms = path.join(sdk, 'platforms')
  if (!existsSync(platforms)) return false
  return readdirSync(platforms).some((name) => name === `android-${ANDROID_COMPILE_SDK}` || name.startsWith(`android-${ANDROID_COMPILE_SDK}.`))
}

/** @param {string} sdk */
export function sdkManager(sdk) {
  const bundled = path.join(sdk, 'cmdline-tools', 'latest', 'bin', 'sdkmanager')
  return existsSync(bundled) ? bundled : 'sdkmanager'
}

/** @param {string} sdk */
export function adb(sdk) {
  const bundled = path.join(sdk, 'platform-tools', 'adb')
  return existsSync(bundled) ? bundled : 'adb'
}

/** @param {string} sdk */
export function emulator(sdk) {
  const bundled = path.join(sdk, 'emulator', 'emulator')
  return existsSync(bundled) ? bundled : 'emulator'
}

/**
 * ABI name from an AVD config.ini. Null when the file names something this CLI does not build.
 * @param {string} text
 * @returns {string | null}
 */
export function abiFromAvdConfig(text) {
  const line = text.split('\n').find((row) => row.startsWith('abi.type='))
  const abi = line?.slice('abi.type='.length).trim()
  return abi && ANDROID_ABIS.includes(abi) ? abi : null
}

/**
 * The ABI `make run-android` should compile: the connected device, else the first AVD, else
 * arm64 on Apple Silicon and x86_64 elsewhere.
 * @param {string} sdk
 */
export function activeAndroidAbi(sdk) {
  const adbPath = adb(sdk)
  const serial = firstOnlineDevice(capture(adbPath, ['devices']) ?? '')
  if (serial) {
    const abi = capture(adbPath, ['-s', serial, 'shell', 'getprop', 'ro.product.cpu.abi'])?.trim()
    if (abi && ANDROID_ABIS.includes(abi)) return abi
  }
  const name = (capture(emulator(sdk), ['-list-avds']) ?? '').split('\n').map((row) => row.trim()).find(Boolean)
  if (name) {
    const config = path.join(os.homedir(), '.android', 'avd', `${name}.avd`, 'config.ini')
    if (existsSync(config)) {
      const abi = abiFromAvdConfig(readFileSync(config, 'utf8'))
      if (abi) return abi
    }
  }
  return process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64'
}

/** @param {string} devices `adb devices` output @returns {string | null} */
export function firstOnlineDevice(devices) {
  const line = devices.split('\n').slice(1).find((row) => /\tdevice$/.test(row))
  return line?.split('\t')[0] ?? null
}

// ---------- iOS ----------

/**
 * Settings for xcodebuild started by this CLI. They override Config/App.xcconfig for that
 * process only, so opening the project in Xcode still previews and indexes.
 */
export const XCODE_AGENT_SETTINGS = ['ENABLE_PREVIEWS=NO', 'COMPILER_INDEX_STORE_ENABLE=NO']

/**
 * @typedef {{ udid: string, name: string, state: string, runtime: string, version: number[] }} Simulator
 */

/**
 * Picks the simulator to build and test on: GEEKNATIVE_IOS_SIMULATOR (name or UDID) if set,
 * otherwise an iPhone on the newest installed iOS runtime, preferring one that's already booted.
 * @returns {Simulator | null}
 */
export function pickSimulator() {
  const json = capture('xcrun', ['simctl', 'list', 'devices', 'available', '--json'])
  return json ? chooseSimulator(JSON.parse(json), process.env.GEEKNATIVE_IOS_SIMULATOR) : null
}

/**
 * The choice behind pickSimulator, from `simctl list devices --json` output. The runtime is
 * always the newest one, so checks run on the same iOS version whichever simulator happens to be
 * booted; booting only breaks ties within that runtime.
 * @param {{ devices?: Record<string, any[]> }} list
 * @param {string} [wanted] a simulator name or UDID
 * @returns {Simulator | null}
 */
export function chooseSimulator(list, wanted) {
  /** @type {Simulator[]} */
  const all = []
  for (const [runtime, devices] of Object.entries(list.devices ?? {})) {
    const match = runtime.match(/iOS-(\d+)-(\d+)(?:-(\d+))?$/)
    if (!match) continue
    const version = match.slice(1).filter(Boolean).map(Number)
    for (const device of devices) {
      if (device.isAvailable === false) continue
      all.push({ udid: device.udid, name: device.name, state: device.state, runtime: `iOS ${version.join('.')}`, version })
    }
  }
  if (wanted) return all.find((sim) => sim.udid === wanted || sim.name === wanted) ?? null
  const iphones = all.filter((sim) => sim.name.startsWith('iPhone'))
  if (!iphones.length) return null
  const newest = iphones.reduce((best, sim) => (compareVersions(sim.version, best.version) > 0 ? sim : best)).version
  const candidates = iphones.filter((sim) => compareVersions(sim.version, newest) === 0)
  return candidates.find((sim) => sim.state === 'Booted') ?? candidates[0]
}

/** @param {number[]} a @param {number[]} b */
function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff) return diff
  }
  return 0
}

/** Xcode's major version, or null when Xcode isn't installed. */
export function xcodeMajorVersion() {
  const out = capture('xcodebuild', ['-version'])
  const match = out?.match(/^Xcode (\d+)/m)
  return match ? Number(match[1]) : null
}
