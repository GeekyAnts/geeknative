// @ts-check
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { copyIfChanged } from '../lib/fsutil.js'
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
 * Slices a launch, a check, or a full gen compiles. A launch and `make check` build the simulator,
 * or the one Android ABI the device or emulator uses. `make gen` builds every slice.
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
  withLogicCacheLock(root, () => {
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
  })
}

/**
 * Cargo output for the logic crate. An explicit CARGO_TARGET_DIR wins. Otherwise the
 * cache lives outside the project, so `make gen` does not leave `core/target` behind.
 * Projects with the same `core/Cargo.lock` and the same Rust compiler share a cache,
 * so a new folder reuses compiled dependencies such as UniFFI. The logic crate itself
 * still rebuilds when its sources change. One build holds the cache at a time.
 * @param {string} root
 */
/** One gen hashes the lock once. Cargo may rewrite it mid-build; later steps must keep that directory. */
const pinnedTargetDirs = new Map()

export function targetDir(root) {
  if (process.env.CARGO_TARGET_DIR) return process.env.CARGO_TARGET_DIR
  const key = path.resolve(root)
  const pinned = pinnedTargetDirs.get(key)
  if (pinned) return pinned
  const dir = cacheTargetDir(root)
  pinnedTargetDirs.set(key, dir)
  return dir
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
  if (!pid) {
    try {
      if (Date.now() - statSync(lock).mtimeMs > 5000) rmSync(lock, { force: true })
    } catch {
      // Released concurrently.
    }
    return
  }
  try {
    process.kill(pid, 0)
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH') rmSync(lock, { force: true })
  }
}

const DEFAULT_WORKSPACE_CRATES = [
  'app',
  'logic',
  'logic-ffi',
  'logic-wasm',
  'logic_wasm',
  'platform',
  'services',
  'settings',
  'shared',
]

/**
 * Checks whether `dir` currently holds compiled workspace artifacts for `root`'s exact `core/` state.
 * @param {string} root
 * @param {string} [dir]
 */
export function isTargetOwner(root, dir = targetDir(root)) {
  const ownerFile = path.join(dir, '.geeknative-owner.json')
  if (!existsSync(ownerFile)) return false
  try {
    const prev = JSON.parse(readFileSync(ownerFile, 'utf8'))
    const resolvedRoot = path.resolve(root)
    if (!prev || prev.root !== resolvedRoot) return false
    const { coreHash } = scanWorkspaceCore(path.join(resolvedRoot, LOGIC_DIR))
    return prev.coreHash === coreHash
  } catch {
    return false
  }
}

/**
 * Ensures a shared Cargo target directory does not reuse stale mtime fingerprints or uplifted
 * `liblogic` binaries from another workspace (or an earlier state of the same workspace whose
 * sources have older mtimes than `invoked.timestamp`). Compiled third-party dependencies stay warm.
 * Must be called while holding `withTargetLock(dir, ...)`, after any glue generation in `root/core`.
 * @param {string} root
 * @param {string} [dir]
 * @returns {() => void} commit callback to invoke after Cargo steps succeed
 */
export function claimTargetDir(root, dir = targetDir(root)) {
  const resolvedRoot = path.resolve(root)
  const coreDir = path.join(resolvedRoot, LOGIC_DIR)
  const { coreHash, crates } = scanWorkspaceCore(coreDir)
  const ownerFile = path.join(dir, '.geeknative-owner.json')
  /** @type {{ root?: string, coreHash?: string, crates?: string[] } | null} */
  let prev = null
  if (existsSync(ownerFile)) {
    try {
      prev = JSON.parse(readFileSync(ownerFile, 'utf8'))
    } catch {
      prev = null
    }
  }
  if (prev && prev.root === resolvedRoot && prev.coreHash === coreHash) {
    return () => {}
  }
  const toClean = new Set([
    ...DEFAULT_WORKSPACE_CRATES,
    ...(Array.isArray(prev?.crates) ? prev.crates : []),
    ...crates,
  ])
  cleanCrateArtifacts(dir, [...toClean])
  mkdirSync(dir, { recursive: true })
  writeFileSync(ownerFile, `${JSON.stringify({ root: '', coreHash: '', crates: [...toClean] })}\n`)
  return () => {
    writeFileSync(ownerFile, `${JSON.stringify({ root: resolvedRoot, coreHash, crates })}\n`)
  }
}

/**
 * Removes compiled workspace crate outputs and fingerprints from `targetRoot` while keeping
 * compiled external dependencies intact. Handles both classic Cargo (`deps/`, `.fingerprint/`)
 * and Cargo 1.100+ (`build/<pkg>/`) target layouts across host and cross-target directories.
 * @param {string} targetRoot
 * @param {string[]} crateNames
 */
export function cleanCrateArtifacts(targetRoot, crateNames) {
  if (!existsSync(targetRoot) || crateNames.length === 0) return
  const pkgSet = new Set(crateNames)
  const idents = [...new Set(crateNames.map((name) => name.replaceAll('-', '_')))]
  /** @type {string[]} */
  const profileDirs = cargoProfileDirs(targetRoot)
  for (const profileDir of profileDirs) {
    const buildSubdir = path.join(profileDir, 'build')
    if (existsSync(buildSubdir)) {
      for (const pkg of pkgSet) {
        rmSync(path.join(buildSubdir, pkg), { recursive: true, force: true })
      }
    }
    const fpDir = path.join(profileDir, '.fingerprint')
    if (existsSync(fpDir)) {
      for (const entry of readdirSync(fpDir)) {
        if ([...pkgSet].some((pkg) => entry.startsWith(`${pkg}-`))) {
          rmSync(path.join(fpDir, entry), { recursive: true, force: true })
        }
      }
    }
    const incDir = path.join(profileDir, 'incremental')
    if (existsSync(incDir)) {
      for (const entry of readdirSync(incDir)) {
        if (idents.some((id) => entry.startsWith(`${id}-`))) {
          rmSync(path.join(incDir, entry), { recursive: true, force: true })
        }
      }
    }
    const depsDir = path.join(profileDir, 'deps')
    if (existsSync(depsDir)) {
      for (const entry of readdirSync(depsDir)) {
        if (idents.some((id) => matchesArtifact(entry, id))) {
          rmSync(path.join(depsDir, entry), { recursive: true, force: true })
        }
      }
    }
    for (const entry of readdirSync(profileDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      if (idents.some((id) => matchesArtifact(entry.name, id))) {
        rmSync(path.join(profileDir, entry.name), { force: true })
      }
    }
  }
}

/** Host and cross-target `debug/` and `release/` directories under a Cargo target root. @param {string} targetRoot */
function cargoProfileDirs(targetRoot) {
  /** @type {string[]} */
  const profileDirs = []
  for (const profile of ['debug', 'release']) {
    const host = path.join(targetRoot, profile)
    if (existsSync(host)) profileDirs.push(host)
  }
  for (const entry of readdirSync(targetRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'debug' || entry.name === 'release' || entry.name === 'tmp') continue
    for (const profile of ['debug', 'release']) {
      const cross = path.join(targetRoot, entry.name, profile)
      if (existsSync(cross)) profileDirs.push(cross)
    }
  }
  return profileDirs
}

/**
 * @param {string} fileName
 * @param {string} ident
 */
function matchesArtifact(fileName, ident) {
  for (const prefix of [`lib${ident}`, ident]) {
    if (fileName === prefix || fileName === `${prefix}.exe`) return true
    if (fileName.startsWith(`${prefix}.`) || fileName.startsWith(`${prefix}-`)) return true
  }
  return false
}

/**
 * @param {string} coreDir
 * @returns {{ coreHash: string, crates: string[] }}
 */
function scanWorkspaceCore(coreDir) {
  const hash = createHash('sha256')
  /** @type {Set<string>} */
  const crates = new Set(DEFAULT_WORKSPACE_CRATES)
  if (!existsSync(coreDir)) return { coreHash: 'empty', crates: [...crates] }
  /** @type {string[]} */
  const files = []
  const walkCore = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'target' || entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walkCore(full)
      else if (entry.isFile()) files.push(full)
    }
  }
  walkCore(coreDir)
  files.sort()
  for (const file of files) {
    const relPath = path.relative(coreDir, file).split(path.sep).join('/')
    const bytes = readFileSync(file)
    hash.update(relPath).update('\0').update(bytes).update('\0')
    if (path.basename(file) === 'Cargo.toml') {
      const text = bytes.toString('utf8')
      for (const match of text.matchAll(/^\s*name\s*=\s*"([^"]+)"/gm)) {
        crates.add(match[1])
      }
    }
  }
  return { coreHash: hash.digest('hex'), crates: [...crates].sort() }
}

/** Rust targets a shared-logic build needs for these apps. iOS targets are macOS-only. @param {readonly string[]} platforms */
export function rustTargetsFor(platforms) {
  /** @type {string[]} */
  const targets = []
  if (platforms.includes('ios') && process.platform === 'darwin') targets.push(...IOS_TARGETS.map(([triple]) => triple))
  if (platforms.includes('android')) targets.push(...ANDROID_TARGETS.map(([triple]) => triple))
  if (platforms.includes('web')) targets.push('wasm32-unknown-unknown')
  return targets
}

/** @param {string} root */
export function cacheTargetDir(root) {
  const lock = path.join(root, LOGIC_DIR, 'Cargo.lock')
  const material = existsSync(lock) ? readFileSync(lock) : path.resolve(root)
  const id = createHash('sha256').update(rustcVersion()).update('\0').update(material).digest('hex').slice(0, 16)
  return path.join(cargoCacheRoot(), id)
}

let cachedRustcVersion = ''

function rustcVersion() {
  if (cachedRustcVersion) return cachedRustcVersion
  const result = spawnSync('rustc', ['--version'], { encoding: 'utf8', env: cargoEnv() })
  cachedRustcVersion = result.status === 0 ? result.stdout.trim() : 'unknown'
  return cachedRustcVersion
}

const CACHE_LOCK_WAIT_MS = 30 * 60 * 1000

/**
 * Holds the shared Cargo cache while `fn` runs. A second build waits, instead of writing
 * the same target directory at the same time.
 * @template T
 * @param {string} root
 * @param {() => T} fn
 * @returns {T}
 */
export function withLogicCacheLock(root, fn) {
  const lockFile = acquireCacheLock(targetDir(root))
  try {
    return fn()
  } finally {
    rmSync(lockFile, { force: true })
  }
}

/** @param {string} dir */
function acquireCacheLock(dir) {
  mkdirSync(dir, { recursive: true })
  const lockFile = path.join(dir, '.geeknative-cargo.lock')
  const started = Date.now()
  while (true) {
    try {
      const fd = openSync(lockFile, 'wx')
      writeSync(fd, String(process.pid))
      closeSync(fd)
      return lockFile
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error
      if (cacheLockStale(lockFile)) {
        try {
          rmSync(lockFile, { force: true })
        } catch {
          // The owner released it between the check and the remove.
        }
        continue
      }
      if (Date.now() - started > CACHE_LOCK_WAIT_MS) {
        throw new CliError('logic: the shared Cargo cache stayed busy. Wait for the other build to finish, then run `make gen` again.')
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
}

/** @param {string} lockFile */
function cacheLockStale(lockFile) {
  /** @type {string} */
  let text
  try {
    text = readFileSync(lockFile, 'utf8')
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT'
  }
  const pid = Number(text)
  if (!pid) {
    try {
      return Date.now() - statSync(lockFile).mtimeMs > 5000
    } catch {
      return true
    }
  }
  try {
    process.kill(pid, 0)
    return false
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH'
  }
}

/** Removes a Cargo target left in the project by an earlier gen. The live cache is kept. @param {string} root */
export function removeProjectTarget(root) {
  const dir = path.join(root, LOGIC_DIR, 'target')
  if (path.resolve(dir) === path.resolve(targetDir(root))) return
  rmSync(dir, { recursive: true, force: true })
}

/** Directory for a tool shared by every project, such as one wasm-bindgen version. @param {string} name */
export function logicToolDir(name) {
  return path.join(cargoCacheRoot(), name)
}

/**
 * Holds a shared tool directory while `fn` installs into it.
 * @template T
 * @param {string} name
 * @param {() => T} fn
 * @returns {T}
 */
export function withToolLock(name, fn) {
  const lockFile = acquireCacheLock(logicToolDir(name))
  try {
    return fn()
  } finally {
    rmSync(lockFile, { force: true })
  }
}

function cargoCacheRoot() {
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Caches', 'geeknative', 'logic')
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'geeknative', 'logic')
  }
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'geeknative', 'logic')
}

/** Cargo profile for every library the apps link. Tests stay on the debug profile. */
export const APP_LIB_PROFILE = 'release'

/** Host cdylib that UniFFI reads metadata from. @param {string} root */
export function hostLibrary(root) {
  const file = process.platform === 'darwin' ? 'liblogic.dylib' : process.platform === 'win32' ? 'logic.dll' : 'liblogic.so'
  return path.join(targetDir(root), APP_LIB_PROFILE, file)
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
      runCargo(root, ['build', '-p', 'logic-ffi', '--lib', '--release', '--target', triple], link)
      const from = path.join(targetDir(root), triple, APP_LIB_PROFILE, 'liblogic.so')
      const rel = androidLib(abi)
      installAndroidLib(from, abs(root, rel))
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
      runCargo(root, ['build', '-p', 'logic-ffi', '--lib', '--release', '--target', triple])
      const from = path.join(targetDir(root), triple, APP_LIB_PROFILE, 'liblogic.a')
      const rel = IOS_LIBS[/** @type {'device' | 'simulator'} */ (dest)]
      copyIfChanged(from, abs(root, rel))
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
  const bin = androidNdkBin()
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

/**
 * wasm32 compile only. wasm-bindgen glue is produced by bindings.js, which needs this artifact.
 * App wasm uses the release profile so the committed glue matches `make check`.
 * @param {string} root
 */
export function wasmLibrary(root) {
  runCargo(root, ['build', '-p', 'logic-wasm', '--lib', '--release', '--target', 'wasm32-unknown-unknown'])
  return path.join(targetDir(root), 'wasm32-unknown-unknown', APP_LIB_PROFILE, 'logic_wasm.wasm')
}

/**
 * Copies a Cargo `.so` into jniLibs after stripping debuginfo with the NDK llvm-strip.
 * Staging keeps `copyIfChanged` stable: the Cargo artifact and the stripped dest differ.
 * @param {string} from
 * @param {string} dest
 */
function installAndroidLib(from, dest) {
  mkdirSync(path.dirname(dest), { recursive: true })
  const staged = `${dest}.strip`
  copyFileSync(from, staged)
  try {
    stripAndroidDebug(staged)
    copyIfChanged(staged, dest)
  } finally {
    rmSync(staged, { force: true })
  }
}

/** @param {string} file */
function stripAndroidDebug(file) {
  const strip = path.join(androidNdkBin(), process.platform === 'win32' ? 'llvm-strip.exe' : 'llvm-strip')
  if (!existsSync(strip)) {
    throw new CliError(`logic: llvm-strip was not found at ${strip}. Install the Android NDK.`)
  }
  const result = spawnSync(strip, ['--strip-debug', file], { encoding: 'utf8' })
  if (result.status !== 0) {
    const detail = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
    throw new CliError(`logic: llvm-strip failed for ${file}.${detail ? `\n${detail}` : ''}`)
  }
}

/** LLVM tools directory for the selected Android NDK. */
function androidNdkBin() {
  const ndk = findNdk()
  const hosts = readdirSync(path.join(ndk, 'toolchains', 'llvm', 'prebuilt'))
  const host = hosts[0]
  if (!host) throw new CliError(`logic: the Android NDK at ${ndk} has no LLVM toolchain.`)
  return path.join(ndk, 'toolchains', 'llvm', 'prebuilt', host, 'bin')
}
