// @ts-check
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { ANDROID_ABIS } from './build.js'
import { IOS_LIBS, LOGIC_CARGO, LOGIC_CRATE, LOGIC_DIR, LOGIC_LOCK, LOGIC_PLATFORM_CARGO, LOGIC_PLATFORM_RS, LOGIC_SERVICES_CARGO, LOGIC_SERVICES_RS, LOGIC_WORKSPACE_CARGO, androidLib } from './layout.js'

/** Gitignored record of the last successful shared-logic gen. */
export const FINGERPRINT_FILE = '.geeknative/logic-fingerprint.json'

/**
 * Which binding outputs a gen must already have before it can skip Cargo.
 * A later gen that asks for a native library the record does not cover compiles only that slice.
 * @typedef {{
 *   ios: boolean,
 *   android: boolean,
 *   web: boolean,
 *   iosDevice: boolean,
 *   iosSimulator: boolean,
 *   androidAbis: string[],
 * }} LogicScope
 */

/**
 * @param {string} root
 * @param {{ id: string, rust: { crate: string, version: string }, local?: { package?: string } }[]} packages
 * @param {object} sdk
 */
export function hashLogicInputs(root, packages, sdk) {
  const hash = createHash('sha256')
  hash.update(stable({
    sdk,
    packages: packages.map((pkg) => ({
      id: pkg.id,
      crate: pkg.rust.crate,
      version: pkg.rust.version,
      path: pkg.local?.package ?? null,
    })),
  }))
  for (const rel of logicInputFiles(root)) {
    hash.update(rel)
    hash.update('\0')
    hash.update(readFileSync(path.join(root, rel)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

/**
 * User Rust plus the lockfile. glue.rs and sdk.rs are generated, so they are outputs, not inputs.
 * @param {string} root
 * @returns {string[]} repo-relative paths, sorted
 */
export function logicInputFiles(root) {
  /** @type {string[]} */
  const files = []
  for (const rel of [LOGIC_WORKSPACE_CARGO, LOGIC_CARGO, LOGIC_LOCK, LOGIC_PLATFORM_CARGO, LOGIC_SERVICES_CARGO]) {
    if (existsSync(path.join(root, rel))) files.push(rel)
  }
  for (const src of [
    path.join(root, LOGIC_CRATE, 'src'),
    path.join(root, LOGIC_DIR, 'crates', 'modules'),
    path.join(root, LOGIC_DIR, 'crates', 'services', 'src'),
  ]) {
    if (!existsSync(src)) continue
    for (const file of walkFiles(src)) {
      const rel = path.relative(root, file).split(path.sep).join('/')
      const base = path.basename(rel)
      if (base === 'glue.rs' || base === 'sdk.rs' || rel === LOGIC_PLATFORM_RS || rel === LOGIC_SERVICES_RS) continue
      files.push(rel)
    }
  }
  return files.sort()
}

/**
 * @typedef {{ ios: string[], android: string[] }} MissingSlices
 * @typedef {{
 *   sources: { path: string, content: string }[],
 *   binaries: string[],
 *   missing: MissingSlices,
 *   tested: string | null,
 * }} FreshOutputs
 */

/**
 * Reads a matching fingerprint.
 * Null when the inputs changed, a generated source or wasm file was edited, or bindings
 * for a requested platform were never built. A native slice this command still needs is
 * listed in `missing` so the caller can compile only that slice.
 * A requested native library is checked by size and mtime, not by reading it.
 * Libraries this command does not ask for are kept without reading them.
 * An older record that still stores a content hash is hashed once; the next save stores the stat.
 * @param {string} root
 * @param {string} inputs
 * @param {LogicScope} scope
 * @returns {FreshOutputs | null}
 */
export function loadFreshOutputs(root, inputs, scope) {
  const record = readRecord(root)
  if (!record || record.inputs !== inputs || !bindingsCovered(record.scope, scope)) return null
  /** @type {{ path: string, content: string }[]} */
  const sources = []
  for (const [rel, digest] of Object.entries(record.sources)) {
    const file = path.join(root, rel)
    if (!existsSync(file) || hashText(readFileSync(file, 'utf8')) !== digest) return null
    sources.push({ path: rel, content: readFileSync(file, 'utf8') })
  }
  /** @type {Set<string>} */
  const freshLibs = new Set()
  /** @type {string[]} */
  const binaries = []
  for (const [rel, digest] of Object.entries(record.binaries)) {
    const slice = sliceOf(rel)
    if (slice) {
      if (!sliceRequested(slice, scope)) {
        binaries.push(rel)
        continue
      }
      if (!nativeLibFresh(root, rel, digest)) continue
      freshLibs.add(rel)
      binaries.push(rel)
      continue
    }
    const file = path.join(root, rel)
    if (!existsSync(file) || hashBytes(readFileSync(file)) !== digest) return null
    binaries.push(rel)
  }
  return {
    sources,
    binaries,
    missing: missingSlices(scope, freshLibs),
    tested: typeof record.tested === 'string' ? record.tested : null,
  }
}

/**
 * @param {string} root
 * @param {string} inputs
 * @param {LogicScope} scope
 * @param {{ path: string, content: string }[]} sources
 * @param {string[]} binaries
 * @param {{ merge?: boolean, tested?: boolean }} [options]
 * `tested` records that `cargo test` passed for this input hash. A merge keeps a pass for the same hash.
 * A merge with the same input hash also keeps source hashes this run did not rewrite.
 * A different input hash replaces the record, so bindings this run skipped are no longer covered.
 */
export function saveFingerprint(root, inputs, scope, sources, binaries, { merge = false, tested = false } = {}) {
  const previous = merge ? readRecord(root) : null
  const canMerge = Boolean(previous && previous.inputs === inputs)
  /** @type {Record<string, string>} */
  const sourceHashes = {}
  if (canMerge && previous) Object.assign(sourceHashes, previous.sources)
  for (const source of [...sources].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    sourceHashes[source.path] = hashText(source.content)
  }
  /** @type {Record<string, string | NativeLibStat>} */
  const binaryHashes = {}
  if (canMerge && previous) Object.assign(binaryHashes, previous.binaries)
  for (const rel of [...binaries].sort()) {
    binaryHashes[rel] = sliceOf(rel) ? nativeLibStat(root, rel) : hashBytes(readFileSync(path.join(root, rel)))
  }
  const nextScope = canMerge && previous ? unionScope(previous.scope, scope) : scope
  /** @type {{ inputs: string, scope: LogicScope, sources: Record<string, string>, binaries: Record<string, string | NativeLibStat>, tested?: string }} */
  const body = { inputs, scope: nextScope, sources: sourceHashes, binaries: binaryHashes }
  if (tested || (canMerge && previous && previous.tested === inputs)) body.tested = inputs
  const file = path.join(root, FINGERPRINT_FILE)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`)
}

/** @param {string} root */
function readRecord(root) {
  const file = path.join(root, FINGERPRINT_FILE)
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (!parsed || typeof parsed.inputs !== 'string' || !parsed.scope || !parsed.sources || !parsed.binaries) return null
    if (!Array.isArray(parsed.scope.androidAbis)) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Bindings and wasm for the platforms this gen includes. Native slices are separate.
 * @param {LogicScope} saved
 * @param {LogicScope} needed
 */
function bindingsCovered(saved, needed) {
  return (!needed.ios || saved.ios)
    && (!needed.android || saved.android)
    && (!needed.web || saved.web)
}

/**
 * @param {LogicScope} saved
 * @param {LogicScope} needed
 */
function unionScope(saved, needed) {
  const abis = Array.isArray(saved.androidAbis) ? saved.androidAbis : []
  return {
    ios: Boolean(saved.ios || needed.ios),
    android: Boolean(saved.android || needed.android),
    web: Boolean(saved.web || needed.web),
    iosDevice: Boolean(saved.iosDevice || needed.iosDevice),
    iosSimulator: Boolean(saved.iosSimulator || needed.iosSimulator),
    androidAbis: [...new Set([...abis, ...needed.androidAbis])],
  }
}

/**
 * Slices this command asked for whose library is not already fresh.
 * @param {LogicScope} needed
 * @param {Set<string>} freshLibs
 * @returns {MissingSlices}
 */
function missingSlices(needed, freshLibs) {
  /** @type {string[]} */
  const ios = []
  if (needed.iosDevice && !freshLibs.has(IOS_LIBS.device)) ios.push('device')
  if (needed.iosSimulator && !freshLibs.has(IOS_LIBS.simulator)) ios.push('simulator')
  return { ios, android: needed.androidAbis.filter((abi) => !freshLibs.has(androidLib(abi))) }
}

/** @param {string} rel @returns {{ kind: 'ios' | 'android', name: string } | null} */
function sliceOf(rel) {
  if (rel === IOS_LIBS.device) return { kind: 'ios', name: 'device' }
  if (rel === IOS_LIBS.simulator) return { kind: 'ios', name: 'simulator' }
  for (const abi of ANDROID_ABIS) {
    if (rel === androidLib(abi)) return { kind: 'android', name: abi }
  }
  return null
}

/**
 * @param {{ kind: 'ios' | 'android', name: string }} slice
 * @param {LogicScope} scope
 */
function sliceRequested(slice, scope) {
  if (slice.kind === 'ios') return slice.name === 'device' ? scope.iosDevice : scope.iosSimulator
  return scope.androidAbis.includes(slice.name)
}

/** @typedef {{ size: number, mtimeMs: number }} NativeLibStat */

/**
 * Size and mtime of a native library. mtime is whole milliseconds so the JSON round-trip matches.
 * @param {string} root
 * @param {string} rel
 * @returns {NativeLibStat}
 */
function nativeLibStat(root, rel) {
  const stat = statSync(path.join(root, rel))
  return { size: stat.size, mtimeMs: stat.mtime.getTime() }
}

/**
 * A requested native library still matches the record. Stat misses do not read the file.
 * A hex digest from an older fingerprint is hashed once.
 * @param {string} root
 * @param {string} rel
 * @param {unknown} recorded
 */
function nativeLibFresh(root, rel, recorded) {
  const file = path.join(root, rel)
  if (!existsSync(file)) return false
  if (isNativeLibStat(recorded)) {
    const stat = nativeLibStat(root, rel)
    return stat.size === recorded.size && stat.mtimeMs === recorded.mtimeMs
  }
  if (typeof recorded === 'string') return hashBytes(readFileSync(file)) === recorded
  return false
}

/** @param {unknown} value @returns {value is NativeLibStat} */
function isNativeLibStat(value) {
  if (!value || typeof value !== 'object') return false
  const stat = /** @type {NativeLibStat} */ (value)
  return typeof stat.size === 'number' && typeof stat.mtimeMs === 'number'
}

/** @param {unknown} value */
const stable = (value) => JSON.stringify(value)

/** @param {string} text */
const hashText = (text) => createHash('sha256').update(text).digest('hex')

/** @param {Buffer} bytes */
const hashBytes = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** @param {string} dir @returns {string[]} */
function walkFiles(dir) {
  /** @type {string[]} */
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walkFiles(full))
    else if (entry.isFile()) files.push(full)
  }
  return files
}
