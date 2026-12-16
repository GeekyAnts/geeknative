import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { hashLogicInputs, loadFreshOutputs, logicInputFiles, saveFingerprint } from '../src/logic/fingerprint.js'
import { tempDir } from './helpers.js'

const scope = { ios: true, android: true, web: true, iosDevice: false, iosSimulator: false, androidAbis: [] }

function fixture() {
  const root = tempDir()
  mkdirSync(path.join(root, 'logic', 'src'), { recursive: true })
  writeFileSync(path.join(root, 'logic', 'Cargo.toml'), '[package]\nname = "logic"\n')
  writeFileSync(path.join(root, 'logic', 'src', 'lib.rs'), 'pub fn hello() {}\n')
  writeFileSync(path.join(root, 'logic', 'src', 'glue.rs'), '// generated\n')
  return root
}

test('logic inputs ignore generated glue and sdk', () => {
  const root = fixture()
  const before = hashLogicInputs(root, [], { version: '0.1.0' })
  writeFileSync(path.join(root, 'logic', 'src', 'glue.rs'), '// different\n')
  writeFileSync(path.join(root, 'logic', 'src', 'sdk.rs'), '// sdk\n')
  assert.equal(hashLogicInputs(root, [], { version: '0.1.0' }), before)
  assert.deepEqual(logicInputFiles(root), ['logic/Cargo.toml', 'logic/src/lib.rs'])
  writeFileSync(path.join(root, 'logic', 'src', 'lib.rs'), 'pub fn goodbye() {}\n')
  assert.notEqual(hashLogicInputs(root, [], { version: '0.1.0' }), before)
})

test('a matching fingerprint reloads outputs, and a hand edit misses', () => {
  const root = fixture()
  const inputs = hashLogicInputs(root, [], { version: '0.1.0' })
  const sources = [{ path: 'logic/src/glue.rs', content: '// generated\n' }]
  mkdirSync(path.join(root, 'apps', 'web', 'src', 'generated', 'logic'), { recursive: true })
  const wasm = path.join(root, 'apps', 'web', 'src', 'generated', 'logic', 'logic_bg.wasm')
  writeFileSync(wasm, Buffer.from([1, 2, 3]))
  saveFingerprint(root, inputs, scope, sources, ['apps/web/src/generated/logic/logic_bg.wasm'])

  const hit = loadFreshOutputs(root, inputs, scope)
  assert.ok(hit)
  assert.deepEqual(hit.sources, sources)
  assert.deepEqual(hit.binaries, ['apps/web/src/generated/logic/logic_bg.wasm'])
  assert.equal(loadFreshOutputs(root, inputs, { ...scope, iosSimulator: true }), null)
  assert.equal(loadFreshOutputs(root, inputs, { ...scope, androidAbis: ['arm64-v8a'] }), null)

  writeFileSync(path.join(root, 'logic', 'src', 'glue.rs'), '// edited\n')
  assert.equal(loadFreshOutputs(root, inputs, scope), null)
})
