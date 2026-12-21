// @ts-check
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { posixRelative } from '../codegen/packages.js'
import { CliError, log } from '../lib/log.js'
import { hold } from '../lib/progress.js'
import { cargoEnv } from './build.js'
import { LOGIC_CRATE } from './layout.js'
import { BRIDGE_DIR, sdkManifest } from './manifest.js'

export { BRIDGE_DIR, readLogicSdk, sdkManifest } from './manifest.js'

/**
 * One installed capability package, as recorded in contracts/packages.json.
 * @typedef {{
 *   id: string,
 *   rust: { crate: string, version: string, sdkCore: string },
 *   local?: { package: string, sdkCore: string },
 * }} InstalledPackage
 */

/**
 * Writes the app crate's glue.rs, uniffi.toml, and the SDK stamp.
 * Returns the scanned ABI so gen can emit view models from the same read.
 * Installed packages depend on crates.io versions of `geeknative-sdk-core` and each capability crate,
 * so `sdk.rs` uses that shared crate instead of an inlined copy.
 * @param {string} root
 * @param {InstalledPackage[]} [packages]
 */
export function prepareGlue(root, packages = []) {
  const sdk = sdkManifest()
  const env = cargoEnv()
  delete env.CARGO_TARGET_DIR
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-abi-'))
  const abiFile = path.join(dir, 'abi.json')
  const sdkCore = packages[0]?.rust.sdkCore
  const sdkCorePath = packages.find((pkg) => pkg.local?.sdkCore)?.local?.sdkCore
  log.step('logic', 'preparing the logic bridge…')
  const pulse = hold('preparing the logic bridge')
  /** @type {unknown} */
  let abi
  try {
    const result = spawnSync(
      'cargo',
      [
        'run',
        '--quiet',
        '--',
        'prepare',
        '--logic-dir',
        path.join(root, LOGIC_CRATE),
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
        ...packages.flatMap((pkg) => [
          '--sdk',
          pkg.id,
          '--sdk-crate',
          `${pkg.rust.crate}=${pkg.rust.version}`,
          ...(pkg.local?.package ? ['--sdk-crate-path', `${pkg.rust.crate}=${posixRelative(LOGIC_CRATE, pkg.local.package)}`] : []),
        ]),
        ...(sdkCore ? ['--sdk-core', sdkCore] : []),
        ...(sdkCorePath ? ['--sdk-core-path', posixRelative(LOGIC_CRATE, sdkCorePath)] : []),
        '--abi-out',
        abiFile,
      ],
      { cwd: BRIDGE_DIR, env, encoding: 'utf8' },
    )
    if (result.error || result.status !== 0) {
      const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}\n${result.error?.message ?? ''}`.trim()
      throw new CliError(detail || 'logic: could not read lib.rs.')
    }
    abi = JSON.parse(readFileSync(abiFile, 'utf8'))
  } finally {
    pulse.stop()
    rmSync(dir, { recursive: true, force: true })
  }
  log.ok('logic', 'prepared the logic bridge')
  return abi
}

/**
 * Capability crates are crates.io dependencies stamped onto the app crate's Cargo.toml.
 * Nothing is copied into `.geeknative/sdks`.
 * @param {InstalledPackage[]} [_packages]
 * @returns {{ path: string, content: string }[]}
 */
export function sdkCrateSources(_packages = []) {
  return []
}
