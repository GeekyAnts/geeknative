// @ts-check
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { posixRelative } from '../codegen/packages.js'
import { CliError, log } from '../lib/log.js'
import { hold } from '../lib/progress.js'
import { cargoEnv, cleanCrateArtifacts, withToolLock } from './build.js'
import { LOGIC_CRATE } from './layout.js'
import { BRIDGE_DIR, sdkManifest } from './manifest.js'

export { BRIDGE_DIR, readLogicSdk, sdkManifest } from './manifest.js'

/**
 * Ensures a compiled binary from `packages/geeknative/logic` (`geeknative-logic` or `uniffi-bindgen`)
 * matches its current Rust sources, building once under a shared tool lock when needed.
 * @param {string} binName
 * @param {string} pkgName
 * @param {string[]} sourceDirs relative directories under BRIDGE_DIR whose files affect this binary
 * @returns {string} absolute path to the compiled binary
 */
export function ensureBridgeBinary(binName, pkgName, sourceDirs) {
  const exe = process.platform === 'win32' ? `${binName}.exe` : binName
  const debugDir = path.join(BRIDGE_DIR, 'target', 'debug')
  const bin = path.join(debugDir, exe)
  const stamp = path.join(debugDir, `.${binName}.sha256`)
  const hash = bridgeSourceHash(pkgName, sourceDirs)
  if (existsSync(bin) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === hash) {
    return bin
  }
  return withToolLock('logic-bridge', () => {
    if (existsSync(bin) && existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === hash) {
      return bin
    }
    cleanCrateArtifacts(path.join(BRIDGE_DIR, 'target'), [pkgName, binName])
    const env = cargoEnv()
    delete env.CARGO_TARGET_DIR
    const built = spawnSync('cargo', ['build', '-p', pkgName, '--quiet'], {
      cwd: BRIDGE_DIR,
      env,
      encoding: 'utf8',
    })
    if (built.error || built.status !== 0) {
      const detail = `${built.stdout ?? ''}\n${built.stderr ?? ''}\n${built.error?.message ?? ''}`.trim()
      throw new CliError(`logic: could not build ${binName}.\n${detail}`)
    }
    mkdirSync(debugDir, { recursive: true })
    writeFileSync(stamp, `${hash}\n`)
    return bin
  })
}

/**
 * @param {string} pkgName
 * @param {string[]} sourceDirs
 */
function bridgeSourceHash(pkgName, sourceDirs) {
  const hash = createHash('sha256').update(pkgName).update('\0')
  for (const manifest of ['Cargo.toml', 'Cargo.lock']) {
    const file = path.join(BRIDGE_DIR, manifest)
    if (existsSync(file)) hash.update(manifest).update('\0').update(readFileSync(file)).update('\0')
  }
  /** @type {string[]} */
  const files = []
  const collect = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'target') continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) collect(full)
      else files.push(full)
    }
  }
  for (const relDir of sourceDirs) collect(path.join(BRIDGE_DIR, relDir))
  files.sort()
  for (const file of files) {
    hash.update(path.relative(BRIDGE_DIR, file)).update('\0').update(readFileSync(file)).update('\0')
  }
  return hash.digest('hex')
}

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
    const bin = ensureBridgeBinary('geeknative-logic', 'geeknative-logic', ['src'])
    const result = spawnSync(
      bin,
      [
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
