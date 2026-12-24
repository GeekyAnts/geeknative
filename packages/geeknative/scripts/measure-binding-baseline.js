#!/usr/bin/env node
// @ts-check
/**
 * Records the Phase 1 binding baseline: native vs shared Settings, plus the
 * test-only large-state fixture. Writes JSON next to the fixture.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = path.resolve(here, '../test/fixtures/binding-perf')
const outFile = path.join(fixture, 'baseline.json')
const wasmDir = path.join(fixture, 'wasm-node')
const targetRoot = process.env.CARGO_TARGET_DIR || path.join(fixture, 'target')

function run(command, args, cwd = fixture) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`)
  }
  return result.stdout
}

function percentile(sorted, pct) {
  if (sorted.length === 0) return 0
  return sorted[Math.floor(((sorted.length - 1) * pct) / 100)]
}

function sample(count, body) {
  for (let i = 0; i < 20; i++) body()
  const times = []
  const heap = []
  for (let i = 0; i < count; i++) {
    const before = process.memoryUsage().heapUsed
    const start = performance.now()
    body()
    times.push((performance.now() - start) * 1e6)
    heap.push(Math.max(0, process.memoryUsage().heapUsed - before))
  }
  times.sort((a, b) => a - b)
  heap.sort((a, b) => a - b)
  return {
    p50Ns: Math.round(percentile(times, 50)),
    p95Ns: Math.round(percentile(times, 95)),
    p99Ns: Math.round(percentile(times, 99)),
    allocBytesP50: percentile(heap, 50),
  }
}

function nativeSettings() {
  let appearance = 'system'
  return sample(5_000, () => {
    appearance = appearance === 'dark' ? 'light' : 'dark'
  })
}

async function wasmWorkloads() {
  run('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '--lib'])
  mkdirSync(wasmDir, { recursive: true })
  run('wasm-bindgen', [
    path.join(targetRoot, 'wasm32-unknown-unknown/release/binding_perf.wasm'),
    '--out-dir',
    wasmDir,
    '--out-name',
    'binding_perf',
    '--target',
    'nodejs',
  ])
  writeFileSync(path.join(wasmDir, 'package.json'), `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`)
  const wasm = createRequire(path.join(wasmDir, 'package.json'))('./binding_perf.js')
  const settings = new wasm.WasmSettingsStore()
  const catalog = new wasm.WasmCatalogStore()
  const loadStart = performance.now()
  const loaded = new wasm.WasmCatalogStore()
  const catalogLoadMs = performance.now() - loadStart
  loaded.free()

  const settingsShared = sample(2_000, () => {
    settings.dispatch_dark()
    settings.appearance()
  })
  const catalogSelect = sample(200, () => {
    catalog.select_first()
  })
  const catalogSearch = sample(100, () => {
    let query = ''
    for (const ch of 'running shoes') {
      query += ch
      catalog.set_query(query)
    }
  })
  const catalogTick = sample(200, () => {
    catalog.tick()
  })
  const catalogBurst = sample(40, () => {
    for (let i = 0; i < 60; i++) catalog.tick()
  })
  const products = catalog.product_count()
  settings.free()
  catalog.free()
  return {
    wasmBytes: readFileSync(path.join(wasmDir, 'binding_perf_bg.wasm')).length,
    catalogLoadMs,
    products,
    settingsSharedDispatchThenState: settingsShared,
    catalogSelect,
    catalogSearch,
    catalogTick,
    catalogBurst60: catalogBurst,
    ffiCallsPerSharedAction: 2,
    frameBudgetNs: { hz60: 16_670_000, hz120: 8_330_000 },
  }
}

const rust = JSON.parse(run('cargo', ['run', '--release', '--quiet', '--bin', 'measure']))
const native = nativeSettings()
const wasm = await wasmWorkloads()

const baseline = {
  recordedAt: new Date().toISOString(),
  host: `${process.platform}-${process.arch}`,
  notes: [
    'Shared Settings currently crosses the bridge twice per action: dispatch, then state().',
    'Native Settings assigns appearance in process and makes no FFI call.',
    'The catalog fixture holds 1000 products and lives only under packages/geeknative/test/fixtures.',
    'Dispatch times are host measurements. Full UI frame time still depends on SwiftUI, Compose, and the browser.',
    'rssKb is the measure binary resident set after the Rust samples.',
  ],
  nativeSettingsJs: native,
  rust,
  wasm,
}

writeFileSync(outFile, `${JSON.stringify(baseline, null, 2)}\n`)
console.log(outFile)
