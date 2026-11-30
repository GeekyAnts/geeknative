// @ts-check
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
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

/** Cargo's output directory, honoring CARGO_TARGET_DIR. @param {string} root */
export function targetDir(root) {
  return process.env.CARGO_TARGET_DIR || path.join(root, LOGIC_DIR, 'target')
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
  for (const [triple, abi] of ANDROID_TARGETS) {
    runCargo(root, ['build', '--lib', '--target', triple])
    const from = path.join(targetDir(root), triple, 'debug', 'liblogic.so')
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
    runCargo(root, ['build', '--lib', '--target', triple])
    const from = path.join(targetDir(root), triple, 'debug', 'liblogic.a')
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
export function wasmLibrary(root) {
  runCargo(root, ['build', '--lib', '--target', 'wasm32-unknown-unknown'])
  return path.join(targetDir(root), 'wasm32-unknown-unknown', 'debug', 'logic.wasm')
}
