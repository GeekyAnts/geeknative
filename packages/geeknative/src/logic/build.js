// @ts-check
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CliError } from '../lib/log.js'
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

/**
 * @param {string} root
 * @param {string[]} args
 */
export function runCargo(root, args) {
  const result = spawnSync('cargo', args, {
    cwd: path.join(root, LOGIC_DIR),
    env: cargoEnv(),
    encoding: 'utf8',
  })
  if (result.error && /** @type {NodeJS.ErrnoException} */ (result.error).code === 'ENOENT') {
    throw new CliError('logic: cargo was not found. Install Rust from https://rustup.rs, then run `make gen` again.')
  }
  if (result.status !== 0) {
    const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().split('\n').slice(-30).join('\n')
    throw new CliError(`logic: \`cargo ${args.join(' ')}\` failed.\n${detail}`)
  }
}

/** Generated UniFFI and wasm-bindgen crate. Gitignored. @param {string} root */
export function shimDir(root) {
  return path.join(root, LOGIC_DIR, 'target', 'sdk')
}

/** Shim build output. Independent of CARGO_TARGET_DIR so it does not collide with the app crate. @param {string} root */
export function shimTarget(root) {
  return path.join(shimDir(root), 'target')
}

/**
 * Builds the generated shim. The app crate itself stays an rlib.
 * @param {string} root
 * @param {string[]} args
 */
export function runShim(root, args, extraEnv = {}) {
  const env = { ...cargoEnv(), ...extraEnv }
  delete env.CARGO_TARGET_DIR
  const result = spawnSync('cargo', args, { cwd: shimDir(root), env, encoding: 'utf8' })
  if (result.error && /** @type {NodeJS.ErrnoException} */ (result.error).code === 'ENOENT') {
    throw new CliError('logic: cargo was not found. Install Rust from https://rustup.rs, then run `make gen` again.')
  }
  if (result.status !== 0) {
    const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().split('\n').slice(-40).join('\n')
    throw new CliError(`logic: \`cargo ${args.join(' ')}\` failed.\n${detail}`)
  }
}

/** Host cdylib that UniFFI reads metadata from. @param {string} root */
export function hostLibrary(root) {
  const file = process.platform === 'darwin' ? 'liblogic.dylib' : process.platform === 'win32' ? 'logic.dll' : 'liblogic.so'
  return path.join(shimTarget(root), 'debug', file)
}

/**
 * Compiles gitignored binaries for the named platforms.
 * @param {string} root
 * @param {Platform} platform
 * @returns {string[]} relative paths written
 */
export function buildPlatform(root, platform) {
  if (platform === 'android') return buildAndroid(root)
  if (platform === 'ios') return buildIos(root)
  throw new CliError(`logic: ${platform} is not a native library target.`)
}

/** @param {string} root */
function buildAndroid(root) {
  /** @type {string[]} */
  const written = []
  const link = androidLinkEnv()
  for (const [triple, abi] of ANDROID_TARGETS) {
    runShim(root, ['build', '--lib', '--target', triple], link)
    const from = path.join(shimTarget(root), triple, 'debug', 'liblogic.so')
    const rel = androidLib(abi)
    mkdirSync(path.dirname(abs(root, rel)), { recursive: true })
    copyFileSync(from, abs(root, rel))
    written.push(rel)
  }
  return written
}

/** @param {string} root */
function buildIos(root) {
  if (process.platform !== 'darwin') {
    throw new CliError('logic: iOS libraries need macOS with Xcode.')
  }
  /** @type {string[]} */
  const written = []
  for (const [triple, dest] of IOS_TARGETS) {
    runShim(root, ['build', '--lib', '--target', triple])
    const from = path.join(shimTarget(root), triple, 'debug', 'liblogic.a')
    const rel = IOS_LIBS[/** @type {'device' | 'simulator'} */ (dest)]
    mkdirSync(path.dirname(abs(root, rel)), { recursive: true })
    copyFileSync(from, abs(root, rel))
    written.push(rel)
  }
  return written
}

/**
 * wasm32 compile only. wasm-bindgen glue is produced by bindings.js, which needs this artifact.
 * @param {string} root
 */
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

export function wasmLibrary(root) {
  runShim(root, ['build', '--lib', '--target', 'wasm32-unknown-unknown'])
  return path.join(shimTarget(root), 'wasm32-unknown-unknown', 'debug', 'logic.wasm')
}
