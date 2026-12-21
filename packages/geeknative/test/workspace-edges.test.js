import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { REPO } from './helpers.js'

const workspace = path.join(REPO, 'template', 'core')

test('template core dependency edges stay inside the workspace rules', () => {
  const members = memberDirs()
  const moduleNames = new Set(
    readdirSync(path.join(workspace, 'crates', 'modules')).filter((name) =>
      existsSync(path.join(workspace, 'crates', 'modules', name, 'Cargo.toml')),
    ),
  )
  for (const dir of members) {
    const cargo = readFileSync(path.join(workspace, dir, 'Cargo.toml'), 'utf8')
    const name = cargo.match(/name = "([^"]+)"/)?.[1]
    assert.ok(name, `${dir} has a package name`)
    const deps = dependencyNames(cargo)
    for (const dep of deps) assert.ok(allowed(name, dep, moduleNames), `${name} must not depend on ${dep}`)
  }
})

function memberDirs() {
  const text = readFileSync(path.join(workspace, 'Cargo.toml'), 'utf8')
  return [...text.matchAll(/"([^"]+)"/g)]
    .map((match) => match[1])
    .filter((dir) => existsSync(path.join(workspace, dir, 'Cargo.toml')))
}

/** @param {string} cargo */
function dependencyNames(cargo) {
  /** @type {string[]} */
  const names = []
  let inDeps = false
  for (const line of cargo.split('\n')) {
    if (/^\[.*dependencies.*\]/.test(line)) {
      inDeps = true
      continue
    }
    if (line.startsWith('[')) inDeps = false
    if (!inDeps) continue
    const name = line.trim().split('=')[0]?.trim() ?? ''
    if (name && !name.startsWith('#')) names.push(name)
  }
  return names
}

/**
 * @param {string} name
 * @param {string} dep
 * @param {Set<string>} moduleNames
 */
function allowed(name, dep, moduleNames) {
  if (name === 'platform') return dep === 'shared' || dep === 'serde'
  if (name === 'services') return ['shared', 'platform', 'serde', 'serde_json', 'geeknative-sdk-core'].includes(dep)
  if (name === 'app') {
    return dep === 'shared' || dep === 'services' || dep === 'serde' || dep === 'serde_json' || moduleNames.has(dep) || dep.startsWith('geeknative-')
  }
  if (name === 'logic-ffi') return ['app', 'uniffi', 'async-trait'].includes(dep)
  if (name === 'logic-wasm') {
    return ['app', 'serde_json', 'wasm-bindgen', 'wasm-bindgen-futures', 'js-sys'].includes(dep)
  }
  if (moduleNames.has(name)) {
    if (moduleNames.has(dep) && dep !== name) return false
    return ['shared', 'platform', 'services', 'serde', 'serde_json'].includes(dep) || dep.startsWith('geeknative-')
  }
  return false
}
