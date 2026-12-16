// @ts-check
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CliError, color, log } from '../lib/log.js'
import { hold } from '../lib/progress.js'
import { timePhase } from '../lib/timing.js'
import { IOS_LIBS, LOGIC_DIR, abs, androidLib } from './layout.js'

/** @typedef {'ios' | 'android' | 'web'} Platform */

export const PLATFORMS = /** @type {const} */ (['ios', 'android', 'web'])

const ANDROID_TARGETS = [
  ['aarch64-linux-android', 'arm64-v8a'],
  ['armv7-linux-androideabi', 'armeabi-v7a'],
  ['x86_64-linux-android', 'x86_64'],
]

const IOS_TARGETS = [
  ['aarch64-apple-ios', 'device'],
  ['aarch64-apple-ios-sim', 'simulator'],
]

/** Android ABI directory names, in build order. */
export const ANDROID_ABIS = ANDROID_TARGETS.map(([, abi]) => abi)

/**
 * Slices a launch or a full gen compiles. A launch builds the simulator, or the one Android ABI
 * the device or emulator uses. `make gen` and `make check` build every slice.
 * @param {'ios' | 'android'} platform
 * @param {{ active?: boolean, androidAbi?: string }} [options]
 * @returns {string[]}
 */
export function nativeTargetsFor(platform, { active = false, androidAbi = 'arm64-v8a' } = {}) {
  if (platform === 'ios') return active ? ['simulator'] : ['device', 'simulator']
  if (!active) return [...ANDROID_ABIS]
  if (!ANDROID_ABIS.includes(androidAbi)) {
    throw new CliError(`logic: unknown Android ABI "${androidAbi}". Use: ${ANDROID_ABIS.join(', ')}.`)
  }
  return [androidAbi]
}

/**
 * PATH plus ~/.cargo/bin, so gen works when the shell was not restarted after rustup.
 * @param {NodeJS.ProcessEnv} [base]
 */
export function cargoEnv(base = process.env) {
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin')
  const key = process.platform === 'win32' ? 'Path' : 'PATH'
  const current = base[key] ?? ''
  return { ...base, [key]: current.split(path.delimiter).includes(cargoBin) ? current : `${cargoBin}${path.delimiter}${current}` }
}

/** Cargo output for every logic build in this project. @param {string} root */
function logicLog(root) {
  const file = path.join(root, '.geeknative', 'logs', 'logic.log')
  mkdirSync(path.dirname(file), { recursive: true })
  return file
}

/** @param {string[]} args */
function cargoLabel(args) {
  const targetAt = args.indexOf('--target')
  const target = targetAt >= 0 ? args[targetAt + 1] : ''
  if (args[0] === 'test') return 'cargo test'
  if (args[0] === 'build' && target) return `cargo build (${target})`
  if (args[0] === 'build') return 'cargo build'
  return `cargo ${args[0] ?? ''}`.trim()
}

/**
 * @param {string} root
 * @param {string[]} args
 */
export function runCargo(root, args, extraEnv = {}) {
  const label = cargoLabel(args)
  const first = !existsSync(targetDir(root))
  const logFile = logicLog(root)
  appendFileSync(logFile, `\n$ cargo ${args.join(' ')}\n`)
  log.step('logic', `${label}…${first ? ' (first build: allow a few minutes)' : ''} ${color.dim(`log: ${path.relative(root, logFile)}`)}`)
  const pulse = hold(label)
  try {
    const result = spawnSync('cargo', args, {
      cwd: path.join(root, LOGIC_DIR),
      env: { ...cargoEnv(), CARGO_TARGET_DIR: targetDir(root), ...extraEnv },
      encoding: 'utf8',
    })
    appendFileSync(logFile, `${result.stdout ?? ''}${result.stderr ?? ''}`)
    if (result.error && /** @type {NodeJS.ErrnoException} */ (result.error).code === 'ENOENT') {
      throw new CliError('logic: cargo was not found. Install Rust from https://rustup.rs, then run `make gen` again.')
    }
    if (result.status !== 0) {
      const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().split('\n').slice(-30).join('\n')
      throw new CliError(`logic: \`cargo ${args.join(' ')}\` failed.\n${detail}`)
    }
  } finally {
    pulse.stop()
  }
  log.ok('logic', label)
}

/**
 * Cargo output for the logic crate. An explicit CARGO_TARGET_DIR wins. Otherwise the
 * cache lives outside the project, so `make gen` does not leave `logic/target` behind.
 * @param {string} root
 */
export function targetDir(root) {
  return process.env.CARGO_TARGET_DIR || cacheTargetDir(root)
}

/**
 * One Cargo target directory is shared by every gen of a project, and the test suite
 * points a copied crate at the template's target to reuse dependency builds.
 * The linked library is always `liblogic`, so two gens must not link or read it at once.
 * @template T
 * @param {string} dir
 * @param {() => T} fn
 * @returns {T}
 */
export function withTargetLock(dir, fn) {
  mkdirSync(dir, { recursive: true })
  const lock = path.join(dir, '.geeknative.lock')
  const deadline = Date.now() + 20 * 60 * 1000
  for (;;) {
    let fd
    try {
      fd = openSync(lock, 'wx')
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error
      if (Date.now() > deadline) {
        throw new CliError('logic: timed out waiting for another gen to finish using this Cargo target.')
      }
      reclaimStaleLock(lock)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
      continue
    }
    try {
      writeFileSync(fd, String(process.pid))
      return fn()
    } finally {
      closeSync(fd)
      rmSync(lock, { force: true })
    }
  }
}

/** @param {string} lock */
function reclaimStaleLock(lock) {
  /** @type {string} */
  let text
  try {
    text = readFileSync(lock, 'utf8')
  } catch {
    return
  }
  const pid = Number(text)
  if (!pid) return
  try {
    process.kill(pid, 0)
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH') rmSync(lock, { force: true })
  }
}

/** @param {string} root */
export function cacheTargetDir(root) {
  const id = createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 16)
  return path.join(cargoCacheRoot(), id)
}

/** Removes a Cargo target left in the project by an earlier gen. The live cache is kept. @param {string} root */
export function removeProjectTarget(root) {
  const dir = path.join(root, LOGIC_DIR, 'target')
  if (path.resolve(dir) === path.resolve(targetDir(root))) return
  rmSync(dir, { recursive: true, force: true })
}

function cargoCacheRoot() {
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'geeknative', 'logic')
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'geeknative', 'logic')
  }
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'geeknative', 'logic')
}

/** Host cdylib that UniFFI reads metadata from. @param {string} root */
export function hostLibrary(root) {
  const file = process.platform === 'darwin' ? 'liblogic.dylib' : process.platform === 'win32' ? 'logic.dll' : 'liblogic.so'
  return path.join(targetDir(root), 'debug', file)
}

/**
 * Compiles gitignored binaries for the named platforms.
 * @param {string} root
 * @param {Platform} platform
 * @param {import('../lib/timing.js').PhaseTimer} [timer]
 * @param {string[]} [only] iOS dest names (`device`, `simulator`) or Android ABIs. Omit to build every slice.
 * @returns {string[]} relative paths written
 */
export function buildPlatform(root, platform, timer, only) {
  if (platform === 'android') return buildAndroid(root, timer, only)
  if (platform === 'ios') return buildIos(root, timer, only)
  throw new CliError(`logic: ${platform} is not a native library target.`)
}

/**
 * @param {string} root
 * @param {import('../lib/timing.js').PhaseTimer} [timer]
 * @param {string[]} [only]
 */
function buildAndroid(root, timer, only) {
  /** @type {string[]} */
  const written = []
  const link = androidLinkEnv()
  for (const [triple, abi] of selectedTargets(ANDROID_TARGETS, only, 'Android ABI')) {
    timePhase(timer, `android ${abi}`, () => {
      runCargo(root, ['build', '--lib', '--target', triple], link)
      const from = path.join(targetDir(root), triple, 'debug', 'liblogic.so')
      const rel = androidLib(abi)
      mkdirSync(path.dirname(abs(root, rel)), { recursive: true })
      copyFileSync(from, abs(root, rel))
      written.push(rel)
    })
  }
  return written
}

/**
 * @param {string} root
 * @param {import('../lib/timing.js').PhaseTimer} [timer]
 * @param {string[]} [only]
 */
function buildIos(root, timer, only) {
  if (process.platform !== 'darwin') {
    throw new CliError('logic: iOS libraries need macOS with Xcode.')
  }
  /** @type {string[]} */
  const written = []
  for (const [triple, dest] of selectedTargets(IOS_TARGETS, only, 'iOS slice')) {
    timePhase(timer, `ios ${dest}`, () => {
      runCargo(root, ['build', '--lib', '--target', triple])
      const from = path.join(targetDir(root), triple, 'debug', 'liblogic.a')
      const rel = IOS_LIBS[/** @type {'device' | 'simulator'} */ (dest)]
      mkdirSync(path.dirname(abs(root, rel)), { recursive: true })
      copyFileSync(from, abs(root, rel))
      written.push(rel)
    })
  }
  return written
}

/**
 * @param {[string, string][]} targets
 * @param {string[] | undefined} only
 * @param {string} label
 */
function selectedTargets(targets, only, label) {
  if (!only) return targets
  const known = new Set(targets.map(([, name]) => name))
  for (const name of only) {
    if (!known.has(name)) throw new CliError(`logic: unknown ${label} "${name}". Use: ${[...known].join(', ')}.`)
  }
  return targets.filter(([, name]) => only.includes(name))
}

/** Linker and compiler for the Android NDK, keyed the way Cargo expects. */
function androidLinkEnv() {
  const ndk = findNdk()
  const hosts = readdirSync(path.join(ndk, 'toolchains', 'llvm', 'prebuilt'))
  const host = hosts[0]
  if (!host) throw new CliError(`logic: the Android NDK at ${ndk} has no LLVM toolchain.`)
  const bin = path.join(ndk, 'toolchains', 'llvm', 'prebuilt', host, 'bin')
  const api = '24'
  // Cargo's target triple and the NDK's clang prefix differ for 32-bit ARM.
  const clangPrefix = {
    'aarch64-linux-android': 'aarch64-linux-android',
    'armv7-linux-androideabi': 'armv7a-linux-androideabi',
    'x86_64-linux-android': 'x86_64-linux-android',
  }
  /** @type {NodeJS.ProcessEnv} */
  const env = { ANDROID_NDK_HOME: ndk }
  for (const [triple] of ANDROID_TARGETS) {
    const clang = path.join(bin, `${clangPrefix[triple]}${api}-clang`)
    const key = `CARGO_TARGET_${triple.toUpperCase().replaceAll('-', '_')}_LINKER`
    env[key] = clang
    env[`CC_${triple.replaceAll('-', '_')}`] = clang
  }
  return env
}

/** Highest installed NDK, from ANDROID_NDK_HOME or the Android SDK's ndk/ directory. */
function findNdk() {
  const explicit = process.env.ANDROID_NDK_HOME || process.env.ANDROID_NDK_ROOT
  if (explicit && existsSync(explicit)) return explicit
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'Library', 'Android', 'sdk')
  const root = path.join(sdk, 'ndk')
  if (!existsSync(root)) {
    throw new CliError('logic: Android NDK not found. Install it with the Android SDK, or set ANDROID_NDK_HOME.')
  }
  const versions = readdirSync(root).filter((name) => existsSync(path.join(root, name, 'toolchains'))).sort()
  const latest = versions.at(-1)
  if (!latest) throw new CliError('logic: Android NDK not found. Install it with the Android SDK, or set ANDROID_NDK_HOME.')
  return path.join(root, latest)
}

/** wasm32 compile only. wasm-bindgen glue is produced by bindings.js, which needs this artifact. @param {string} root */
export function wasmLibrary(root) {
  runCargo(root, ['build', '--lib', '--target', 'wasm32-unknown-unknown'])
  return path.join(targetDir(root), 'wasm32-unknown-unknown', 'debug', 'logic.wasm')
}
