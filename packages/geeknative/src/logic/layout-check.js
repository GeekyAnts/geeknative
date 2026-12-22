// @ts-check
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { CliError } from '../lib/log.js'
import { LOGIC_DIR } from './layout.js'

/**
 * Checks the shared-logic crate edges.
 * Missing session, sync, cache, events, or api is fine. A module that depends on another module is not.
 * @param {string} root project root
 */
export function checkCoreLayout(root) {
  const core = path.join(root, LOGIC_DIR)
  /** @type {string[]} */
  const problems = []
  for (const cargo of cargoFiles(core)) {
    const crateDir = path.dirname(cargo)
    const rel = path.relative(core, crateDir).split(path.sep).join('/')
    const role = crateRole(rel)
    for (const dep of pathDependencies(readFileSync(cargo, 'utf8'))) {
      const target = path.relative(core, path.resolve(crateDir, dep.path)).split(path.sep).join('/')
      const why = edgeProblem(role, rel, dep.name, target)
      if (why) problems.push(`${rel}: ${why}`)
    }
  }
  if (problems.length) {
    throw new CliError(`core/ dependency rules:\n${problems.map((line) => `- ${line}`).join('\n')}`)
  }
}

/**
 * @param {string} core
 * @returns {string[]}
 */
function cargoFiles(core) {
  /** @type {string[]} */
  const files = []
  for (const top of ['crates', 'bindings']) {
    const dir = path.join(core, top)
    walk(dir, files)
  }
  return files
}

/**
 * @param {string} dir
 * @param {string[]} files
 */
function walk(dir, files) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name === 'target') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, files)
    else if (entry.name === 'Cargo.toml') files.push(full)
  }
}

/**
 * @param {string} rel path of the crate directory relative to core/
 */
function crateRole(rel) {
  if (rel === 'crates/shared') return 'shared'
  if (rel === 'crates/platform') return 'platform'
  if (rel === 'crates/services') return 'services'
  if (rel === 'crates/app') return 'app'
  if (rel.startsWith('crates/modules/')) return 'module'
  if (rel.startsWith('bindings/')) return 'binding'
  return 'other'
}

/**
 * @param {string} role
 * @param {string} rel
 * @param {string} name
 * @param {string} target path of the dependency relative to core/
 */
function edgeProblem(role, rel, name, target) {
  const moduleDep = target.startsWith('crates/modules/')
  if (role === 'module' && moduleDep) {
    return `depends on ${name}. Modules never import each other.`
  }
  if (role !== 'app' && moduleDep) {
    return `depends on module ${name} (${target}). Only the app crate depends on modules.`
  }
  if (role === 'shared') return `depends on ${name}. shared depends on nothing.`
  if (role === 'platform' && target !== 'crates/shared') {
    return `depends on ${name} (${target}). platform depends only on shared.`
  }
  if (role === 'services' && target !== 'crates/shared' && target !== 'crates/platform') {
    if (name === 'geeknative-sdk-core') return ''
    return `depends on ${name} (${target}). services depends only on shared and platform.`
  }
  if (role === 'binding' && target !== 'crates/app') {
    return `depends on ${name} (${target}). bindings depend only on app.`
  }
  return ''
}

/**
 * @param {string} text
 * @returns {{ name: string, path: string }[]}
 */
function pathDependencies(text) {
  /** @type {{ name: string, path: string }[]} */
  const deps = []
  const re = /([\w-]+)\s*=\s*\{[^}]*?\bpath\s*=\s*"([^"]+)"/gs
  for (const match of text.matchAll(re)) {
    deps.push({ name: match[1], path: match[2] })
  }
  return deps
}
