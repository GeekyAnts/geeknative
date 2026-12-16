// @ts-check
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Gitignored record of the last successful shared-logic gen. */
export const FINGERPRINT_FILE = '.geeknative/logic-fingerprint.json'

/**
 * Which binding outputs a gen must already have before it can skip Cargo.
 * A later gen that asks for a native library the record does not cover still compiles.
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
  for (const rel of ['logic/Cargo.toml', 'logic/Cargo.lock']) {
    if (existsSync(path.join(root, rel))) files.push(rel)
  }
  const src = path.join(root, 'logic', 'src')
  if (existsSync(src)) {
    for (const file of walkFiles(src)) {
      const rel = path.relative(root, file).split(path.sep).join('/')
      if (rel === 'logic/src/glue.rs' || rel === 'logic/src/sdk.rs') continue
      files.push(rel)
    }
  }
  return files.sort()
}

/**
 * Reads a matching fingerprint and returns the generated sources still on disk.
 * Null when the inputs changed, a requested output was never built, or a file was edited.
 * @param {string} root
 * @param {string} inputs
 * @param {LogicScope} scope
 * @returns {{ sources: { path: string, content: string }[], binaries: string[] } | null}
 */
export function loadFreshOutputs(root, inputs, scope) {
  const record = readRecord(root)
  if (!record || record.inputs !== inputs || !scopeCovered(record.scope, scope)) return null
  /** @type {{ path: string, content: string }[]} */
  const sources = []
  for (const [rel, digest] of Object.entries(record.sources)) {
    const file = path.join(root, rel)
    if (!existsSync(file) || hashText(readFileSync(file, 'utf8')) !== digest) return null
    sources.push({ path: rel, content: readFileSync(file, 'utf8') })
  }
  /** @type {string[]} */
  const binaries = []
  for (const [rel, digest] of Object.entries(record.binaries)) {
    const file = path.join(root, rel)
    if (!existsSync(file) || hashBytes(readFileSync(file)) !== digest) return null
    binaries.push(rel)
  }
  return { sources, binaries }
}

/**
 * @param {string} root
 * @param {string} inputs
 * @param {LogicScope} scope
 * @param {{ path: string, content: string }[]} sources
 * @param {string[]} binaries
 */
export function saveFingerprint(root, inputs, scope, sources, binaries) {
  /** @type {Record<string, string>} */
  const sourceHashes = {}
  for (const source of [...sources].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    sourceHashes[source.path] = hashText(source.content)
  }
  /** @type {Record<string, string>} */
  const binaryHashes = {}
  for (const rel of [...binaries].sort()) {
    binaryHashes[rel] = hashBytes(readFileSync(path.join(root, rel)))
  }
  const file = path.join(root, FINGERPRINT_FILE)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ inputs, scope, sources: sourceHashes, binaries: binaryHashes }, null, 2)}\n`)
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
 * @param {LogicScope} saved
 * @param {LogicScope} needed
 */
function scopeCovered(saved, needed) {
  const abis = Array.isArray(saved.androidAbis) ? saved.androidAbis : []
  return (!needed.ios || saved.ios)
    && (!needed.android || saved.android)
    && (!needed.web || saved.web)
    && (!needed.iosDevice || saved.iosDevice)
    && (!needed.iosSimulator || saved.iosSimulator)
    && needed.androidAbis.every((abi) => abis.includes(abi))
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
