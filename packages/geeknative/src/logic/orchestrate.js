// @ts-check
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { CliError, log } from '../lib/log.js'
import { mobileBindings, webBindings } from './bindings.js'
import { PLATFORMS, buildPlatform, hostLibrary, runCargo, runShim } from './build.js'
import { IOS_LIBS, WEB_GLUE_DIR, androidLib, hasLogic } from './layout.js'
import { assertSdkPin, prepareShim } from './sdk.js'

/**
 * Builds the shared crate and returns binding sources for gen to write or compare.
 * No-ops when the project has no logic/Cargo.toml.
 * Does not compile Android, iOS, or wasm artifacts unless that platform was named.
 * @param {string} root
 * @param {{ platforms?: string[], quiet?: boolean }} [options]
 * @returns {{ sources: { path: string, content: string }[], binaries: string[], kept: string[] }}
 */
export function orchestrate(root, { platforms = [], quiet = false } = {}) {
  for (const platform of platforms) {
    if (!PLATFORMS.includes(/** @type {'ios' | 'android' | 'web'} */ (platform))) {
      throw new CliError(`Unknown gen platform "${platform}". Use: ${PLATFORMS.join(', ')}.`)
    }
  }
  if (!hasLogic(root)) return { sources: [], binaries: [], kept: [] }
  if (!quiet) {
    log.step('logic', platforms.length ? `host bindings, then ${platforms.join(', ')}` : 'host bindings')
  }
  assertSdkPin(root)
  prepareShim(root)
  runCargo(root, ['test'])
  runShim(root, ['build', '--lib'])
  /** @type {{ path: string, content: string }[]} */
  const sources = mobileBindings(root, hostLibrary(root))
  /** @type {string[]} */
  const binaries = []
  for (const platform of platforms) {
    if (platform === 'web') {
      const web = webBindings(root)
      sources.push(...web.sources)
      binaries.push(...web.binaries)
    } else binaries.push(...buildPlatform(root, /** @type {'ios' | 'android'} */ (platform)))
  }
  const kept = [
    ...(platforms.includes('web') ? [] : existingWebGlue(root)),
    ...existingNativeLibs(root),
  ]
  return { sources, binaries, kept }
}

/**
 * wasm glue from an earlier `gen web`. Other gen runs must not delete it.
 * @param {string} root
 * @returns {string[]}
 */
/** Libraries from an earlier platform gen. A later plain gen must not delete them. @param {string} root */
function existingNativeLibs(root) {
  const rels = [
    ...Object.values(IOS_LIBS),
    ...['arm64-v8a', 'armeabi-v7a', 'x86_64'].map((abi) => androidLib(abi)),
  ]
  return rels.filter((rel) => existsSync(path.join(root, rel)))
}

function existingWebGlue(root) {
  const dir = path.join(root, WEB_GLUE_DIR)
  if (!existsSync(dir)) return []
  /** @type {string[]} */
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile()) files.push(`${WEB_GLUE_DIR}/${entry.name}`)
  }
  return files
}
