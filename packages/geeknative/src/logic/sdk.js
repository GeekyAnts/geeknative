// @ts-check
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { walk } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'
import { sdkCrateDir } from '../lib/project.js'
import { cargoEnv } from './build.js'
import { BRIDGE_DIR, sdkManifest } from './manifest.js'

export { BRIDGE_DIR, readLogicSdk, sdkManifest } from './manifest.js'

/**
 * Writes logic/src/glue.rs, logic/uniffi.toml, and the SDK stamp.
 * Returns the scanned ABI so gen can emit view models from the same read.
 * @param {string} root
 * @param {string[]} [sdks]
 */
export function prepareGlue(root, sdks = []) {
  const sdk = sdkManifest()
  const env = cargoEnv()
  delete env.CARGO_TARGET_DIR
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-abi-'))
  const abiFile = path.join(dir, 'abi.json')
  try {
    const result = spawnSync(
      'cargo',
      [
        'run',
        '--quiet',
        '--',
        'prepare',
        '--logic-dir',
        path.join(root, 'logic'),
        '--sdk-version',
        sdk.version,
        '--uniffi',
        sdk.uniffi,
        '--wasm-bindgen',
        sdk.wasmBindgen,
        '--wasm-bindgen-futures',
        sdk.wasmBindgenFutures,
        '--js-sys',
        sdk.jsSys,
        '--serde',
        sdk.serde,
        '--serde-json',
        sdk.serdeJson,
        '--async-trait',
        sdk.asyncTrait,
        ...sdks.flatMap((id) => ['--sdk', id]),
        '--abi-out',
        abiFile,
      ],
      { cwd: BRIDGE_DIR, env, encoding: 'utf8' },
    )
    if (result.error || result.status !== 0) {
      const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}\n${result.error?.message ?? ''}`.trim()
      throw new CliError(detail || 'logic: could not read lib.rs.')
    }
    return JSON.parse(readFileSync(abiFile, 'utf8'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Materializes `.geeknative/sdks/sdk-core` plus each enabled SDK crate as deterministic generated files.
 * @param {string[]} sdks
 * @returns {{ path: string, content: string }[]}
 */
export function sdkCrateSources(sdks) {
  if (!sdks.length) return []
  /** @type {{ path: string, content: string }[]} */
  const out = []
  const coreDir = path.join(BRIDGE_DIR, 'sdk-core')
  for (const file of walk(coreDir)) {
    const relPath = path.relative(coreDir, file).split(path.sep).join('/')
    if (relPath.startsWith('target/') || relPath === 'Cargo.lock') continue
    out.push({
      path: `.geeknative/sdks/sdk-core/${relPath}`,
      content: readFileSync(file, 'utf8'),
    })
  }
  for (const id of sdks) {
    const dir = sdkCrateDir(id)
    for (const file of walk(dir)) {
      const relPath = path.relative(dir, file).split(path.sep).join('/')
      if (relPath.startsWith('target/') || relPath === 'Cargo.lock') continue
      let content = readFileSync(file, 'utf8')
      if (relPath === 'Cargo.toml') {
        content = content.replace(
          /geeknative-sdk-core\s*=\s*\{\s*path\s*=\s*"[^"]+"\s*\}/g,
          'geeknative-sdk-core = { path = "../sdk-core" }',
        )
      }
      out.push({
        path: `.geeknative/sdks/${id}/${relPath}`,
        content,
      })
    }
  }
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return out
}
