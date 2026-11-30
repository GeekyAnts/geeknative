// @ts-check
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { CliError } from '../lib/log.js'
import { cargoEnv } from './build.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** Rust tool `geeknative gen` uses to read lib.rs and write glue.rs. */
export const BRIDGE_DIR = path.resolve(here, '../../logic')

/** Writes logic/src/glue.rs and logic/uniffi.toml. @param {string} root */
export function prepareGlue(root) {
  const env = cargoEnv()
  delete env.CARGO_TARGET_DIR
  const result = spawnSync('cargo', ['run', '--quiet', '--', 'prepare', '--logic-dir', path.join(root, 'logic')], {
    cwd: BRIDGE_DIR,
    env,
    encoding: 'utf8',
  })
  if (result.error || result.status !== 0) {
    const detail = `${result.stdout ?? ''}\n${result.stderr ?? ''}\n${result.error?.message ?? ''}`.trim()
    throw new CliError(detail || 'logic: could not read lib.rs.')
  }
}
