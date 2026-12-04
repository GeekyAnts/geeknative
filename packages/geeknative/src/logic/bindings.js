// @ts-check
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    const glueFiles = listFiles(dir)
      .filter((file) => file.endsWith('.js') || file.endsWith('.d.ts'))
      .sort()
    stabilizeWasmGlue(glueFiles, wasmOut)
    /** @type {string[]} */
    const binaries = []
    if (wasmOut) {
      const rel = `${WEB_GLUE_DIR}/${path.basename(wasmOut)}`
      const dest = abs(root, rel)
      mkdirSync(path.dirname(dest), { recursive: true })
      copyFileSync(wasmOut, dest)
      binaries.push(rel)
    }
    const generatedSources = glueFiles
      .map((file) => source(`${WEB_GLUE_DIR}/${path.basename(file)}`, file))
    generatedSources.push(
      { path: `${WEB_GLUE_DIR}/runtime.js`, content: withBanner(WEB_RUNTIME_JS) },
      { path: `${WEB_GLUE_DIR}/runtime.d.ts`, content: withBanner(WEB_RUNTIME_DTS) },
    )
    generatedSources.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    return { sources: generatedSources, binaries }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const WEB_RUNTIME_JS = `let customHttp = null
let customStorage = null
const memoryStorage = new Map()
const plugins = new Map()

export function registerWebLogicPlugin(sdk, handler) {
  if (!handler) plugins.delete(sdk)
  else plugins.set(sdk, handler)
}

export function registerWebLogicPluginIfAbsent(sdk, handler) {
  if (handler && !plugins.has(sdk)) plugins.set(sdk, handler)
}

export function clearWebLogicPlugins() {
  plugins.clear()
}

export function installWebLogicHandlers(options = {}) {
  if ('http' in options) customHttp = options.http ?? null
  if ('storage' in options) customStorage = options.storage ?? null
  if ('plugins' in options) {
    plugins.clear()
    if (options.plugins) {
      for (const [sdk, handler] of Object.entries(options.plugins)) {
        if (handler) plugins.set(sdk, handler)
      }
    }
  }
}

export function resetWebMemoryStorage() {
  memoryStorage.clear()
}

function activeStorage() {
  if (customStorage) return customStorage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return {
    getItem: (key) => (memoryStorage.has(key) ? memoryStorage.get(key) : null),
    setItem: (key, value) => { memoryStorage.set(key, String(value)) },
    removeItem: (key) => { memoryStorage.delete(key) },
    clear: () => { memoryStorage.clear() },
  }
}

export async function hostHttpSend(requestJson) {
  const req = JSON.parse(requestJson)
  if (customHttp) {
    const res = await customHttp(req)
    return JSON.stringify({
      status: res.status,
      headers: res.headers ?? [],
      body: res.body ?? '',
    })
  }
  const headers = new Headers()
  for (const item of req.headers ?? []) {
    headers.append(item.name, item.value)
  }
  const response = await fetch(req.url, {
    method: req.method,
    headers,
    ...(req.body != null ? { body: req.body } : {}),
  })
  const responseHeaders = []
  response.headers.forEach((value, name) => {
    responseHeaders.push({ name, value })
  })
  const body = await response.text()
  return JSON.stringify({
    status: response.status,
    headers: responseHeaders,
    body,
  })
}

export async function hostStorageGet(key) {
  const value = await activeStorage().getItem(key)
  return value ?? null
}

export async function hostStorageSet(key, value) {
  await activeStorage().setItem(key, value)
}

export async function hostStorageRemove(key) {
  const store = activeStorage()
  if (typeof store.removeItem === 'function') await store.removeItem(key)
}

export async function hostStorageClear() {
  const store = activeStorage()
  if (typeof store.clear === 'function') await store.clear()
}

export async function hostPluginInvoke(sdk, method, payloadJson) {
  const handler = plugins.get(sdk)
  if (!handler) {
    return JSON.stringify({
      ok: false,
      code: 'not_installed',
      message: \`SDK plugin '\${sdk}' is not registered\`,
    })
  }
  try {
    const result = await handler(method, payloadJson)
    return typeof result === 'string' ? result : JSON.stringify(result)
  } catch (error) {
    const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'internal'
    const message = error && typeof error === 'object' && typeof error.message === 'string' ? error.message : String(error)
    return JSON.stringify({ ok: false, code, message })
  }
}
`

const WEB_RUNTIME_DTS = `export interface WebHttpHeader {
  name: string
  value: string
}

export interface WebHttpRequest {
  method: string
  url: string
  headers: WebHttpHeader[]
  body?: string | null
}

export interface WebHttpResponse {
  status: number
  headers?: WebHttpHeader[]
  body?: string
}

export interface WebKeyValueStorage {
  getItem(key: string): string | null | Promise<string | null>
  setItem(key: string, value: string): void | Promise<void>
  removeItem?(key: string): void | Promise<void>
  clear?(): void | Promise<void>
}

export type WebLogicPlugin = (method: string, payloadJson: string) => Promise<string> | string

export function registerWebLogicPlugin(sdk: string, handler: WebLogicPlugin | null): void
export function registerWebLogicPluginIfAbsent(sdk: string, handler: WebLogicPlugin): void
export function clearWebLogicPlugins(): void

export function installWebLogicHandlers(options?: {
  http?: ((request: WebHttpRequest) => Promise<WebHttpResponse> | WebHttpResponse) | null
  storage?: WebKeyValueStorage | null
  plugins?: Record<string, WebLogicPlugin> | null
}): void

export function resetWebMemoryStorage(): void
export function hostHttpSend(requestJson: string): Promise<string>
export function hostStorageGet(key: string): Promise<string | null>
export function hostStorageSet(key: string, value: string): Promise<void>
export function hostStorageRemove(key: string): Promise<void>
export function hostStorageClear(): Promise<void>
export function hostPluginInvoke(sdk: string, method: string, payloadJson: string): Promise<string>
`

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

/**
 * Cargo's `-C metadata` includes the host, so a wasm32 build names the
 * closure shim differently on macOS and Linux (`wasm_bindgen_<hash>`,
 * `core_<hash>`, and the `shim_idx` comment). The wasm export and the
 * committed glue must use one stable spelling or `gen --check` fails on
 * the other host. The replacement is the same length, so the wasm stays valid.
 * @param {string[]} glueFiles
 * @param {string | undefined} wasmFile
 */
function stabilizeWasmGlue(glueFiles, wasmFile) {
  /** @type {Map<string, string>} */
  const replacements = new Map()
  for (const file of glueFiles) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/wasm_bindgen_[0-9a-f]{16}/g)) {
      replacements.set(match[0], 'wasm_bindgen_0000000000000000')
    }
    for (const match of text.matchAll(/core_[0-9a-f]{12,16}/g)) {
      replacements.set(match[0], `core_${'0'.repeat(match[0].length - 'core_'.length)}`)
    }
  }
  const stabilize = (text) => {
    let next = text
    for (const [from, to] of replacements) next = next.replaceAll(from, to)
    return next.replaceAll(/shim_idx: \d+/g, 'shim_idx: 0')
  }
  for (const file of glueFiles) {
    const text = readFileSync(file, 'utf8')
    const next = stabilize(text)
    if (next !== text) writeFileSync(file, next)
  }
  if (wasmFile && replacements.size > 0) {
    const bytes = readFileSync(wasmFile)
    let text = bytes.toString('latin1')
    for (const [from, to] of replacements) text = text.replaceAll(from, to)
    const next = Buffer.from(text, 'latin1')
    if (!next.equals(bytes)) writeFileSync(wasmFile, next)
  }
}

/** @param {string} rel @param {string} file @returns {SourceOutput} */
function source(rel, file) {
  let text = readFileSync(file, 'utf8')
  if (rel.endsWith('.swift')) {
    text = makeSwiftNonisolated(text)
    text = text.replaceAll(
      /try! rustCall \{ (uniffi_logic_fn_free_\w+\(handle, \$0\)) \}/g,
      'MainActor.assumeIsolated {\n            try! rustCall { $1 }\n        }',
    )
  }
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

/**
 * The iOS app target sets `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor`.
 * UniFFI's generated Swift bindings (FFI converters, async polling, callback vtables, and
 * value types) must run off the main actor without actor-isolation errors, so we mark every
 * top-level declaration in `Logic.swift` `nonisolated`.
 * @param {string} text
 */
function makeSwiftNonisolated(text) {
  const lines = text.split('\n')
  /** @type {string[]} */
  const out = []
  let depth = 0
  let inIf = 0
  let pendingAccess = false

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('#if ')) {
      inIf++
      out.push(line)
      continue
    }
    if (trimmed.startsWith('#elseif ') || trimmed === '#else') {
      out.push(line)
      continue
    }
    if (trimmed.startsWith('#endif')) {
      inIf = Math.max(0, inIf - 1)
      out.push(line)
      continue
    }

    let next = line
    if (depth === 0 && !trimmed.startsWith('//') && !trimmed.startsWith('/*') && !trimmed.startsWith('*')) {
      if (pendingAccess && /^(enum|struct|class|protocol|extension|func|let|var)\b/.test(line)) {
        next = `nonisolated ${line}`
        pendingAccess = false
      } else if (/^(public|internal|fileprivate|private|open)\s*$/.test(trimmed)) {
        pendingAccess = true
      } else if (
        /^(?:@Sendable\s+)?(?:(?:public|internal|fileprivate|private|open)\s+)?(?:final\s+)?(?:struct|enum|class|protocol|extension|func|let|var)\b/.test(
          line,
        ) &&
        !line.includes('nonisolated ')
      ) {
        if (line.startsWith('@Sendable ')) {
          next = line.replace(/^@Sendable\s+/, '@Sendable nonisolated ')
        } else {
          next = `nonisolated ${line}`
        }
        pendingAccess = false
      } else if (trimmed !== '' && !trimmed.startsWith('@')) {
        pendingAccess = false
      }
    }

    out.push(next)
    // Track top-level brace depth (ignoring single-line comments and string literals).
    const codeOnly = line
      .replace(/\/\/.*$/, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""')
    for (const ch of codeOnly) {
      if (ch === '{') depth++
      else if (ch === '}') depth = Math.max(0, depth - 1)
    }
  }
  return out.join('\n')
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
