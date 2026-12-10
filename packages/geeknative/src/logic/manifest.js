// @ts-check
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CliError } from '../lib/log.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/** Rust SDK `geeknative gen` uses to read lib.rs and write glue.rs. */
export const BRIDGE_DIR = path.resolve(here, '../../logic')

/**
 * Version and dependency pins from the SDK crate's Cargo.toml.
 * @returns {{
 *   version: string,
 *   uniffi: string,
 *   wasmBindgen: string,
 *   wasmBindgenFutures: string,
 *   jsSys: string,
 *   serde: string,
 *   serdeJson: string,
 *   asyncTrait: string,
 * }}
 */
export function sdkManifest() {
  const text = readFileSync(path.join(BRIDGE_DIR, 'Cargo.toml'), 'utf8')
  const block = text.split(/^\[/m).find((part) => part.startsWith('package]'))
  const metadata = text.split(/^\[/m).find((part) => part.startsWith('package.metadata.geeknative]')) ?? ''
  const version = block?.match(/^version = "([^"]+)"/m)?.[1]
  const pin = (/** @type {string} */ key) => metadata.match(new RegExp(`^${key} = "([^"]+)"`, 'm'))?.[1]
  const uniffi = pin('uniffi')
  const wasmBindgen = pin('wasm-bindgen')
  const wasmBindgenFutures = pin('wasm-bindgen-futures')
  const jsSys = pin('js-sys')
  const serde = pin('serde')
  const serdeJson = pin('serde_json')
  const asyncTrait = pin('async-trait')
  if (!version || !uniffi || !wasmBindgen || !wasmBindgenFutures || !jsSys || !serde || !serdeJson || !asyncTrait) {
    throw new CliError('logic: geeknative-logic Cargo.toml is missing its version or pins.')
  }
  return { version, uniffi, wasmBindgen, wasmBindgenFutures, jsSys, serde, serdeJson, asyncTrait }
}

/** crates.io version of `geeknative-sdk-core` shipped with this CLI. */
export function sdkCoreVersion() {
  const text = readFileSync(path.join(BRIDGE_DIR, 'sdk-core', 'Cargo.toml'), 'utf8')
  const version = text.match(/^version = "([^"]+)"/m)?.[1]
  if (!version) throw new CliError('logic: geeknative-sdk-core Cargo.toml is missing a version.')
  return version
}

/**
 * `logic-sdk` value recorded in an app's logic/Cargo.toml.
 * @param {string} text
 * @returns {string | null}
 */
export function readLogicSdk(text) {
  return text.match(/^logic-sdk = "([^"]+)"/m)?.[1] ?? null
}
