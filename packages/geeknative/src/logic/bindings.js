// @ts-check
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CliError } from '../lib/log.js'
import { cargoEnv, targetDir, wasmLibrary } from './build.js'
import { GLUE, LOGIC_DIR, WEB_GLUE_DIR, abs, withBanner } from './layout.js'
import { BRIDGE_DIR, sdkManifest } from './sdk.js'

/**
 * @typedef {{ path: string, content: string }} SourceOutput
 */

const WASM_BINDGEN_VERSION = sdkManifest().wasmBindgen.replace(/^=/, '')

/**
 * UniFFI Kotlin and Swift sources from the host cdylib.
 * File names stay whatever UniFFI emitted so the module map's header reference still matches.
 * @param {string} root
 * @param {string} library absolute path to the host cdylib
 * @returns {SourceOutput[]}
 */
export function mobileBindings(root, library) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-uniffi-'))
  try {
    const kotlinDir = path.join(dir, 'kotlin')
    const swiftDir = path.join(dir, 'swift')
    bindgen(root, library, 'kotlin', kotlinDir)
    bindgen(root, library, 'swift', swiftDir)
    const kotlin = findFile(kotlinDir, (name) => name.endsWith('.kt'))
    return [
      source(GLUE.kotlin, kotlin),
      ...listFiles(swiftDir)
        .filter((file) => /\.(swift|h|modulemap)$/.test(file))
        .map((file) => source(`${path.dirname(GLUE.swift)}/${path.basename(file)}`, file)),
    ]
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * wasm-bindgen JavaScript and TypeScript. Copies the gitignored .wasm next to them.
 * @param {string} root
 * @returns {SourceOutput[]}
 */
export function webBindings(root) {
  const wasm = wasmLibrary(root)
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-wasm-'))
  try {
    const bin = wasmBindgenBin(root)
    const result = spawnSync(bin, [wasm, '--out-dir', dir, '--target', 'bundler'], {
      cwd: path.join(root, 'logic'),
      env: cargoEnv(),
      encoding: 'utf8',
    })
    if (result.status !== 0) {
      throw new CliError(`logic: wasm-bindgen failed.\n${tail(result)}`)
    }
    const wasmOut = listFiles(dir).find((file) => file.endsWith('.wasm'))
    /** @type {string[]} */
    const binaries = []
    if (wasmOut) {
      const rel = `${WEB_GLUE_DIR}/${path.basename(wasmOut)}`
      const dest = abs(root, rel)
      mkdirSync(path.dirname(dest), { recursive: true })
      copyFileSync(wasmOut, dest)
      binaries.push(rel)
    }
    return { sources: listFiles(dir)
      .filter((file) => file.endsWith('.js') || file.endsWith('.d.ts'))
      .sort()
      .map((file) => source(`${WEB_GLUE_DIR}/${path.basename(file)}`, file)), binaries }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * @param {string} root
 * @param {string} library
 * @param {string} language
 * @param {string} outDir
 */
function bindgen(root, library, language, outDir) {
  const env = cargoEnv()
  delete env.CARGO_TARGET_DIR
  const built = spawnSync('cargo', ['build', '-p', 'logic-bindgen', '--quiet'], { cwd: BRIDGE_DIR, env, encoding: 'utf8' })
  if (built.status !== 0) throw new CliError(`logic: could not build uniffi-bindgen.\n${tail(built)}`)
  const bin = path.join(BRIDGE_DIR, 'target', 'debug', process.platform === 'win32' ? 'uniffi-bindgen.exe' : 'uniffi-bindgen')
  const result = spawnSync(bin, [
    'generate', '--library', library, '--language', language, '--out-dir', outDir, '--no-format',
  ], {
    cwd: path.join(root, LOGIC_DIR),
    env,
    encoding: 'utf8',
  })
  if (result.status !== 0) throw new CliError(`logic: uniffi-bindgen failed.\n${tail(result)}`)
}

/**
 * Cached install of the CLI whose version matches the wasm-bindgen crate.
 * @param {string} root
 */
function wasmBindgenBin(root) {
  const tools = path.join(targetDir(root), 'tools')
  const bin = path.join(tools, 'bin', process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen')
  const result = spawnSync(
    'cargo',
    ['install', 'wasm-bindgen-cli', '--version', WASM_BINDGEN_VERSION, '--root', tools, '--quiet'],
    { cwd: os.tmpdir(), env: cargoEnv(), encoding: 'utf8' },
  )
  if (result.status !== 0) throw new CliError(`logic: could not install wasm-bindgen-cli ${WASM_BINDGEN_VERSION}.\n${tail(result)}`)
  return bin
}

/** @param {string} rel @param {string} file @returns {SourceOutput} */
function source(rel, file) {
  let text = readFileSync(file, 'utf8')
  // The app target isolates every function to the main actor. UniFFI marks the
  // lowering functions @Sendable, which Swift 6 rejects on a main-actor function.
  // deinit stays nonisolated, so freeing an object hops back with assumeIsolated.
  // The store is created on the main actor and dropped with the view model.
  if (rel.endsWith('.swift')) {
    text = text.replaceAll('@Sendable ', '')
    text = text.replaceAll(
      /try! rustCall \{ (uniffi_logic_fn_free_\w+\(handle, \$0\)) \}/g,
      'MainActor.assumeIsolated {\n            try! rustCall { $1 }\n        }',
    )
  }
  // Robolectric reports API 34+ but does not expose android.system.SystemCleaner.
  // A real device still uses it. Construction throws, and the JNA cleaner takes over.
  if (rel.endsWith('.kt')) {
    text = text.replace(
      `private fun UniffiCleaner.Companion.create(): UniffiCleaner =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        AndroidSystemCleaner()
    } else {
        UniffiJnaCleaner()
    }`,
      `private fun UniffiCleaner.Companion.create(): UniffiCleaner =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        try {
            AndroidSystemCleaner()
        } catch (_: Throwable) {
            UniffiJnaCleaner()
        }
    } else {
        UniffiJnaCleaner()
    }`,
    )
  }
  return { path: rel.split(path.sep).join('/'), content: withBanner(text) }
}

/** @param {string} dir @param {(name: string) => boolean} match */
function findFile(dir, match) {
  const found = listFiles(dir).find((file) => match(path.basename(file)))
  if (!found) throw new CliError(`logic: bindgen produced no matching file in ${dir}`)
  return found
}

/** @param {string} dir */
function listFiles(dir) {
  /** @type {string[]} */
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...listFiles(full))
    else files.push(full)
  }
  return files
}

/** @param {{ stdout?: string, stderr?: string }} result */
function tail(result) {
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().split('\n').slice(-20).join('\n')
}
