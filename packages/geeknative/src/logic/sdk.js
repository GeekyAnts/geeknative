// @ts-check
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { CliError } from '../lib/log.js'
import { cargoEnv } from './build.js'
import { BRIDGE_DIR, sdkManifest } from './manifest.js'

export { BRIDGE_DIR, readLogicSdk, sdkManifest } from './manifest.js'

/**
 * Writes logic/src/glue.rs, logic/uniffi.toml, and the SDK stamp.
 * Returns the scanned ABI so gen can emit view models from the same read.
 * @param {string} root
 */
export function prepareGlue(root) {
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
