// @ts-check
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError } from '../lib/log.js'
import { cargoEnv } from './build.js'
import { spawnSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))

/** The versioned scanner and bindgen live next to the geeknative package. */
export const SDK_DIR = path.resolve(here, '../../../geeknative-logic')

/** @returns {string} */
export function installedSdkVersion() {
  const toml = readFileSync(path.join(SDK_DIR, 'Cargo.toml'), 'utf8')
  const version = toml.match(/^version = "([^"]+)"/m)?.[1]
  if (!version) throw new CliError('logic: packages/geeknative-logic/Cargo.toml has no version.')
  return version
}

/**
 * The SDK pin in the app crate. Major must match the installed SDK.
 * @param {string} root
 */
export function assertSdkPin(root) {
  const toml = readFileSync(path.join(root, 'logic', 'Cargo.toml'), 'utf8')
  const pinned = toml.match(/\[package\.metadata\.geeknative\][\s\S]*?^sdk = "([^"]+)"/m)?.[1]
  if (!pinned) {
    throw new CliError('logic: set package.metadata.geeknative sdk in logic/Cargo.toml to the SDK version.')
  }
  const installed = installedSdkVersion()
  if (pinned.split('.')[0] !== installed.split('.')[0]) {
    throw new CliError(
      `logic: this project pins SDK ${pinned}, but this GeekNative provides SDK ${installed}. Bump the pin or use the matching GeekNative.`,
    )
  }
  return installed
}

/** Writes logic/target/sdk from lib.rs. @param {string} root */
export function prepareShim(root) {
  const env = cargoEnv()
  delete env.CARGO_TARGET_DIR
  const result = spawnSync('cargo', ['run', '--quiet', '--', 'prepare', '--logic-dir', path.join(root, 'logic')], {
    cwd: SDK_DIR,
    env,
    encoding: 'utf8',
  })
  if (result.status !== 0) {
    const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
    throw new CliError(detail || 'logic: the SDK could not read lib.rs.')
  }
}
