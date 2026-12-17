import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { copyIfChanged } from '../src/lib/fsutil.js'
import { FINGERPRINT_FILE, hashLogicInputs, loadFreshOutputs, logicInputFiles, saveFingerprint } from '../src/logic/fingerprint.js'
import { IOS_LIBS, LOGIC_CARGO, LOGIC_GLUE, LOGIC_LIB, androidLib } from '../src/logic/layout.js'
import { tempDir } from './helpers.js'

const scope = { ios: true, android: true, web: true, iosDevice: false, iosSimulator: false, androidAbis: [] }

function fixture() {
  const root = tempDir()
  mkdirSync(path.join(root, 'core', 'crates', 'app', 'src'), { recursive: true })
  mkdirSync(path.dirname(path.join(root, LOGIC_GLUE)), { recursive: true })
  writeFileSync(path.join(root, LOGIC_CARGO), '[package]\nname = "logic"\n')
  writeFileSync(path.join(root, LOGIC_LIB), 'pub fn hello() {}\n')
  writeFileSync(path.join(root, LOGIC_GLUE), '// generated\n')
  return root
}

test('logic inputs ignore generated glue and sdk', () => {
  const root = fixture()
  const before = hashLogicInputs(root, [], { version: '0.1.0' })
  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'glue.rs'), '// different\n')
  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'sdk.rs'), '// sdk\n')
  assert.equal(hashLogicInputs(root, [], { version: '0.1.0' }), before)
  assert.deepEqual(logicInputFiles(root), [LOGIC_CARGO, 'core/crates/app/src/lib.rs'])
  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'lib.rs'), 'pub fn goodbye() {}\n')
  assert.notEqual(hashLogicInputs(root, [], { version: '0.1.0' }), before)
})

test('a matching fingerprint reloads outputs, and a hand edit misses', () => {
  const root = fixture()
  const inputs = hashLogicInputs(root, [], { version: '0.1.0' })
  const sources = [{ path: 'core/crates/app/src/glue.rs', content: '// generated\n' }]
  mkdirSync(path.join(root, 'apps', 'web', 'src', 'generated', 'logic'), { recursive: true })
  const wasm = path.join(root, 'apps', 'web', 'src', 'generated', 'logic', 'logic_bg.wasm')
  writeFileSync(wasm, Buffer.from([1, 2, 3]))
  saveFingerprint(root, inputs, scope, sources, ['apps/web/src/generated/logic/logic_bg.wasm'])

  const hit = loadFreshOutputs(root, inputs, scope)
  assert.ok(hit)
  assert.deepEqual(hit.sources, sources)
  assert.deepEqual(hit.binaries, ['apps/web/src/generated/logic/logic_bg.wasm'])
  assert.deepEqual(hit.missing, { ios: [], android: [] })

  const simulator = loadFreshOutputs(root, inputs, { ...scope, iosSimulator: true })
  assert.ok(simulator)
  assert.deepEqual(simulator.missing, { ios: ['simulator'], android: [] })
  assert.deepEqual(simulator.sources, sources)
  const android = loadFreshOutputs(root, inputs, { ...scope, androidAbis: ['arm64-v8a'] })
  assert.ok(android)
  assert.deepEqual(android.missing, { ios: [], android: ['arm64-v8a'] })

  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'glue.rs'), '// edited\n')
  assert.equal(loadFreshOutputs(root, inputs, scope), null)
})

test('a missing slice merges into the fingerprint and a stale library is rebuilt alone', () => {
  const root = fixture()
  const inputs = hashLogicInputs(root, [], { version: '0.1.0' })
  const sources = [{ path: 'core/crates/app/src/glue.rs', content: '// generated\n' }]
  const wasmRel = 'apps/web/src/generated/logic/logic_bg.wasm'
  mkdirSync(path.join(root, 'apps', 'web', 'src', 'generated', 'logic'), { recursive: true })
  writeFileSync(path.join(root, wasmRel), Buffer.from([1, 2, 3]))
  saveFingerprint(root, inputs, scope, sources, [wasmRel])

  const simRel = IOS_LIBS.simulator
  mkdirSync(path.dirname(path.join(root, simRel)), { recursive: true })
  writeFileSync(path.join(root, simRel), Buffer.from([9, 9]))
  saveFingerprint(root, inputs, { ...scope, iosSimulator: true }, sources, [simRel], { merge: true })

  const covered = loadFreshOutputs(root, inputs, { ...scope, iosSimulator: true, iosDevice: true })
  assert.ok(covered)
  assert.deepEqual(covered.missing, { ios: ['device'], android: [] })
  assert.ok(covered.binaries.includes(wasmRel))
  assert.ok(covered.binaries.includes(simRel))

  writeFileSync(path.join(root, simRel), Buffer.from([4, 5, 6]))
  const stale = loadFreshOutputs(root, inputs, { ...scope, iosSimulator: true })
  assert.ok(stale)
  assert.deepEqual(stale.missing, { ios: ['simulator'], android: [] })
  assert.equal(stale.binaries.includes(simRel), false)
  assert.ok(stale.binaries.includes(wasmRel))

  const abiRel = androidLib('arm64-v8a')
  mkdirSync(path.dirname(path.join(root, abiRel)), { recursive: true })
  writeFileSync(path.join(root, abiRel), Buffer.from([7]))
  saveFingerprint(root, inputs, { ...scope, androidAbis: ['arm64-v8a'] }, sources, [abiRel], { merge: true })
  const both = loadFreshOutputs(root, inputs, { ...scope, iosSimulator: true, androidAbis: ['arm64-v8a'] })
  assert.ok(both)
  assert.deepEqual(both.missing.android, [])
  assert.ok(both.binaries.includes(abiRel))
  assert.ok(both.binaries.includes(wasmRel))
})

test('a merge keeps source hashes this run did not rewrite when the inputs match', () => {
  const root = fixture()
  const inputs = hashLogicInputs(root, [], { version: '0.1.0' })
  const swift = { path: 'apps/ios/App/Generated/Logic.swift', content: 'swift\n' }
  const web = { path: 'core/crates/app/src/glue.rs', content: '// generated\n' }
  mkdirSync(path.join(root, 'apps', 'ios', 'App', 'Generated'), { recursive: true })
  writeFileSync(path.join(root, swift.path), swift.content)
  const wasmRel = 'apps/web/src/generated/logic/logic_bg.wasm'
  mkdirSync(path.dirname(path.join(root, wasmRel)), { recursive: true })
  writeFileSync(path.join(root, wasmRel), Buffer.from([1]))
  saveFingerprint(root, inputs, scope, [swift, web], [wasmRel])

  saveFingerprint(root, inputs, { ...scope, ios: false }, [web], [wasmRel], { merge: true })
  const kept = loadFreshOutputs(root, inputs, scope)
  assert.ok(kept)
  assert.ok(kept.sources.some((source) => source.path === swift.path))

  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'lib.rs'), 'pub fn goodbye() {}\n')
  const changed = hashLogicInputs(root, [], { version: '0.1.0' })
  saveFingerprint(root, changed, { ...scope, ios: false, android: false }, [web], [wasmRel], { merge: true })
  const record = JSON.parse(readFileSync(path.join(root, FINGERPRINT_FILE), 'utf8'))
  assert.equal(record.sources[swift.path], undefined)
  assert.equal(record.scope.ios, false)
  assert.equal(loadFreshOutputs(root, changed, scope), null)
})

test('a passed cargo test is remembered for the input hash', () => {
  const root = fixture()
  const inputs = hashLogicInputs(root, [], { version: '0.1.0' })
  const sources = [{ path: 'core/crates/app/src/glue.rs', content: '// generated\n' }]
  const wasmRel = 'apps/web/src/generated/logic/logic_bg.wasm'
  mkdirSync(path.join(root, 'apps', 'web', 'src', 'generated', 'logic'), { recursive: true })
  writeFileSync(path.join(root, wasmRel), Buffer.from([1, 2, 3]))
  saveFingerprint(root, inputs, scope, sources, [wasmRel], { tested: true })

  const passed = loadFreshOutputs(root, inputs, scope)
  assert.ok(passed)
  assert.equal(passed.tested, inputs)

  saveFingerprint(root, inputs, scope, sources, [wasmRel], { merge: true })
  const kept = loadFreshOutputs(root, inputs, scope)
  assert.ok(kept)
  assert.equal(kept.tested, inputs)

  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'lib.rs'), 'pub fn goodbye() {}\n')
  const changed = hashLogicInputs(root, [], { version: '0.1.0' })
  saveFingerprint(root, changed, scope, sources, [wasmRel])
  const fresh = loadFreshOutputs(root, changed, scope)
  assert.ok(fresh)
  assert.equal(fresh.tested, null)
})

test('a native library matches on size and mtime, and an old hash is still accepted', () => {
  const root = fixture()
  const inputs = hashLogicInputs(root, [], { version: '0.1.0' })
  const sources = [{ path: 'core/crates/app/src/glue.rs', content: '// generated\n' }]
  const wasmRel = 'apps/web/src/generated/logic/logic_bg.wasm'
  mkdirSync(path.join(root, 'apps', 'web', 'src', 'generated', 'logic'), { recursive: true })
  writeFileSync(path.join(root, wasmRel), Buffer.from([1, 2, 3]))
  const simRel = IOS_LIBS.simulator
  const simFile = path.join(root, simRel)
  mkdirSync(path.dirname(simFile), { recursive: true })
  const bytes = Buffer.from([1, 2, 3, 4])
  writeFileSync(simFile, bytes)
  const asked = { ...scope, iosSimulator: true }
  saveFingerprint(root, inputs, asked, sources, [wasmRel, simRel])

  const saved = JSON.parse(readFileSync(path.join(root, FINGERPRINT_FILE), 'utf8'))
  assert.equal(typeof saved.binaries[simRel], 'object')
  assert.equal(typeof saved.binaries[wasmRel], 'string')

  const stamped = statSync(simFile)
  writeFileSync(simFile, Buffer.from([9, 9, 9, 9]))
  utimesSync(simFile, stamped.atime, stamped.mtime)
  const trusted = loadFreshOutputs(root, inputs, asked)
  assert.ok(trusted)
  assert.deepEqual(trusted.missing, { ios: [], android: [] })

  writeFileSync(simFile, Buffer.from([1]))
  const resized = loadFreshOutputs(root, inputs, asked)
  assert.ok(resized)
  assert.deepEqual(resized.missing, { ios: ['simulator'], android: [] })

  writeFileSync(simFile, bytes)
  saved.binaries[simRel] = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(path.join(root, FINGERPRINT_FILE), `${JSON.stringify(saved, null, 2)}\n`)
  const legacy = loadFreshOutputs(root, inputs, asked)
  assert.ok(legacy)
  assert.deepEqual(legacy.missing, { ios: [], android: [] })
})

test('copyIfChanged leaves an identical file untouched', () => {
  const root = tempDir()
  const from = path.join(root, 'from.bin')
  const to = path.join(root, 'out', 'to.bin')
  writeFileSync(from, Buffer.from([1, 2, 3]))
  assert.equal(copyIfChanged(from, to), true)
  const stamped = statSync(to).mtimeMs
  assert.equal(copyIfChanged(from, to), false)
  assert.equal(statSync(to).mtimeMs, stamped)
  writeFileSync(from, Buffer.from([4, 5, 6]))
  assert.equal(copyIfChanged(from, to), true)
  assert.deepEqual([...readFileSync(to)], [4, 5, 6])
})
