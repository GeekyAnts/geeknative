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
 * @returns {{ version: string, uniffi: string, wasmBindgen: string }}
 */
export function sdkManifest() {
  const text = readFileSync(path.join(BRIDGE_DIR, 'Cargo.toml'), 'utf8')
  const block = text.split(/^\[/m).find((part) => part.startsWith('package]'))
  const version = block?.match(/^version = "([^"]+)"/m)?.[1]
  const uniffi = text.match(/^uniffi = "([^"]+)"/m)?.[1]
  const wasmBindgen = text.match(/^wasm-bindgen = "([^"]+)"/m)?.[1]
  if (!version || !uniffi || !wasmBindgen) {
    throw new CliError('logic: geeknative-logic Cargo.toml is missing its version or pins.')
  }
  return { version, uniffi, wasmBindgen }
}

/**
 * `logic-sdk` value recorded in an app's logic/Cargo.toml.
 * @param {string} text
 * @returns {string | null}
 */
export function readLogicSdk(text) {
  return text.match(/^logic-sdk = "([^"]+)"/m)?.[1] ?? null
}
