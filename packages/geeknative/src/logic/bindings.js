// @ts-check
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { copyIfChanged } from '../lib/fsutil.js'
import { CliError, log } from '../lib/log.js'
import { hold } from '../lib/progress.js'
import { timePhase } from '../lib/timing.js'
import { cargoEnv, logicToolDir, wasmLibrary, withToolLock } from './build.js'
import { GLUE, LOGIC_DIR, WEB_GLUE_DIR, abs, withBanner } from './layout.js'
import { BRIDGE_DIR, ensureBridgeBinary, sdkManifest } from './sdk.js'

/**
 * @typedef {{ path: string, content: string }} SourceOutput
 */

const WASM_BINDGEN_VERSION = sdkManifest().wasmBindgen.replace(/^=/, '')

/**
 * UniFFI Kotlin and Swift sources from the host cdylib.
 * File names stay whatever UniFFI emitted so the module map's header reference still matches.
 * A language left out is not generated, so a project without that app does not run its bindgen.
 * @param {string} root
 * @param {string} library absolute path to the host cdylib
 * @param {{ kotlin?: boolean, swift?: boolean, timer?: import('../lib/timing.js').PhaseTimer }} [which]
 * @returns {SourceOutput[]}
 */
export function mobileBindings(root, library, { kotlin = true, swift = true, timer } = {}) {
  if (!kotlin && !swift) return []
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-uniffi-'))
  try {
    /** @type {SourceOutput[]} */
    const sources = []
    if (kotlin) {
      timePhase(timer, 'bindgen kotlin', () => {
        const kotlinDir = path.join(dir, 'kotlin')
        bindgen(root, library, 'kotlin', kotlinDir)
        sources.push(source(GLUE.kotlin, findFile(kotlinDir, (name) => name.endsWith('.kt'))))
      })
    }
    if (swift) {
      timePhase(timer, 'bindgen swift', () => {
        const swiftDir = path.join(dir, 'swift')
        bindgen(root, library, 'swift', swiftDir)
        sources.push(
          ...listFiles(swiftDir)
            .filter((file) => /\.(swift|h|modulemap)$/.test(file))
            .map((file) => source(`${path.dirname(GLUE.swift)}/${path.basename(file)}`, file)),
        )
      })
    }
    return sources
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * wasm-bindgen JavaScript and TypeScript. Copies the gitignored .wasm next to them.
 * @param {string} root
 * @param {import('../lib/timing.js').PhaseTimer} [timer]
 * @returns {{ sources: SourceOutput[], binaries: string[] }}
 */
export function webBindings(root, timer) {
  const wasm = timePhase(timer, 'wasm', () => wasmLibrary(root))
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-wasm-'))
  try {
    const bin = timePhase(timer, 'wasm-bindgen-cli', () => wasmBindgenBin())
    const result = timePhase(timer, 'wasm-bindgen', () => spawnSync(bin, [wasm, '--out-dir', dir, '--out-name', 'logic', '--target', 'bundler'], {
      cwd: path.join(root, LOGIC_DIR),
      env: cargoEnv(),
      encoding: 'utf8',
    }))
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
      copyIfChanged(wasmOut, abs(root, rel))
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

export function installWebLogicHandlers(options = {}) {
  if ('http' in options) customHttp = options.http ?? null
  if ('storage' in options) customStorage = options.storage ?? null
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

const logicPlugins = new Map()

export function registerLogicPlugin(sdk, plugin) {
  logicPlugins.set(sdk, plugin)
}

function parseDevReport(text) {
  try {
    const value = JSON.parse(text)
    if (!value || typeof value.message !== 'string') return null
    if (value.kind !== 'runtime' && value.kind !== 'build') return null
    return value
  } catch {
    return null
  }
}

function formatDevReport(report) {
  const prefix = report.kind === 'build' ? 'build' : 'logic'
  let out = prefix + ': ' + report.message
  const location = report.location
  if (location && location.file) {
    out += '\\n  at ' + location.file + ':' + location.line + ':' + (location.column || 1)
  }
  if (report.at) out += '\\n  in ' + report.at
  if (report.trace) {
    out += '\\n  trace:'
    const lines = String(report.trace).split('\\n')
    for (const line of lines) out += '\\n    ' + line
  }
  return out
}

export function hostLogicReport(line) {
  const text = String(line)
  const report = parseDevReport(text)
  const readable = report ? formatDevReport(report) : text
  console.error(readable)
  const hot = import.meta.hot
  if (hot) hot.send('geeknative:logic-error', readable)
  if (report && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('geeknative-error', { detail: report }))
  }
}

export async function hostPluginInvoke(sdk, method, payloadJson) {
  const plugin = logicPlugins.get(sdk)
  if (!plugin) {
    return JSON.stringify({
      ok: false,
      code: 'not_installed',
      message: "SDK plugin '" + sdk + "' host is not configured",
    })
  }
  const result = await plugin(method, payloadJson)
  return typeof result === 'string' ? result : JSON.stringify(result)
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

export function installWebLogicHandlers(options?: {
  http?: ((request: WebHttpRequest) => Promise<WebHttpResponse> | WebHttpResponse) | null
  storage?: WebKeyValueStorage | null
}): void

export function resetWebMemoryStorage(): void
export function hostHttpSend(requestJson: string): Promise<string>
export function hostStorageGet(key: string): Promise<string | null>
export function hostStorageSet(key: string, value: string): Promise<void>
export function hostStorageRemove(key: string): Promise<void>
export function hostStorageClear(): Promise<void>
export function registerLogicPlugin(
  sdk: string,
  plugin: (method: string, payloadJson: string) => Promise<string> | string,
): void
export function hostLogicReport(line: string): void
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
  const label = `generating ${language} bindings`
  log.step('logic', `${label}…`)
  const pulse = hold(label)
  try {
    const bin = ensureBridgeBinary('uniffi-bindgen', 'logic-bindgen', ['bindgen'])
    const result = spawnSync(bin, [
      'generate', '--library', library, '--language', language, '--out-dir', outDir, '--no-format',
    ], {
      cwd: path.join(root, LOGIC_DIR),
      env,
      encoding: 'utf8',
    })
    if (result.status !== 0) throw new CliError(`logic: uniffi-bindgen failed.\n${tail(result)}`)
  } finally {
    pulse.stop()
  }
  log.ok('logic', label)
}

function wasmBindgenHome() {
  return logicToolDir(`wasm-bindgen-${WASM_BINDGEN_VERSION}`)
}

function wasmBindgenPath() {
  return path.join(wasmBindgenHome(), 'bin', process.platform === 'win32' ? 'wasm-bindgen.exe' : 'wasm-bindgen')
}

/** True when the wasm-bindgen CLI matching this SDK is already installed for every project. */
export function wasmBindgenReady() {
  const bin = wasmBindgenPath()
  if (!existsSync(bin)) return false
  const version = spawnSync(bin, ['--version'], { encoding: 'utf8' })
  return version.status === 0 && version.stdout.includes(WASM_BINDGEN_VERSION)
}

/** Installs the wasm-bindgen CLI when the cached binary is missing or the wrong version. */
export function ensureWasmBindgen() {
  return wasmBindgenBin()
}

/** Target triple used by official wasm-bindgen GitHub release tarballs, or null when unsupported. */
export function prebuiltWasmBindgenTarget(platform = process.platform, arch = process.arch) {
  if (platform === 'darwin' && arch === 'arm64') return 'aarch64-apple-darwin'
  if (platform === 'darwin' && arch === 'x64') return 'x86_64-apple-darwin'
  if (platform === 'linux' && arch === 'x64') return 'x86_64-unknown-linux-musl'
  if (platform === 'linux' && arch === 'arm64') return 'aarch64-unknown-linux-gnu'
  return null
}

function tryInstallPrebuiltWasmBindgen() {
  const target = prebuiltWasmBindgenTarget()
  if (!target) return false
  const stem = `wasm-bindgen-${WASM_BINDGEN_VERSION}-${target}`
  const url = `https://github.com/wasm-bindgen/wasm-bindgen/releases/download/${WASM_BINDGEN_VERSION}/${stem}.tar.gz`
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'geeknative-wb-dl-'))
  try {
    const archive = path.join(tmp, `${stem}.tar.gz`)
    const dl = spawnSync('curl', ['-fsSL', '--retry', '2', '--connect-timeout', '10', '-o', archive, url], {
      encoding: 'utf8',
    })
    if (dl.status !== 0 || !existsSync(archive)) return false
    const untar = spawnSync('tar', ['-xzf', archive, '-C', tmp], { encoding: 'utf8' })
    if (untar.status !== 0) return false
    const extractedDir = path.join(tmp, stem)
    if (!existsSync(path.join(extractedDir, 'wasm-bindgen'))) return false
    const binDir = path.join(wasmBindgenHome(), 'bin')
    mkdirSync(binDir, { recursive: true })
    for (const tool of ['wasm-bindgen', 'wasm-bindgen-test-runner', 'wasm2es6js']) {
      const from = path.join(extractedDir, tool)
      if (!existsSync(from)) continue
      const to = path.join(binDir, tool)
      const staged = `${to}.tmp.${process.pid}`
      copyFileSync(from, staged)
      chmodSync(staged, 0o755)
      renameSync(staged, to)
    }
    return wasmBindgenReady()
  } catch {
    return false
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

function wasmBindgenBin() {
  if (wasmBindgenReady()) return wasmBindgenPath()
  return withToolLock(`wasm-bindgen-${WASM_BINDGEN_VERSION}`, () => {
    if (wasmBindgenReady()) return wasmBindgenPath()
    const label = 'installing wasm-bindgen'
    log.step('logic', `${label}… (first time: allow a minute)`)
    const pulse = hold(label)
    try {
      if (!tryInstallPrebuiltWasmBindgen()) {
        const result = spawnSync(
          'cargo',
          ['install', 'wasm-bindgen-cli', '--version', WASM_BINDGEN_VERSION, '--root', wasmBindgenHome(), '--quiet'],
          { cwd: os.tmpdir(), env: cargoEnv(), encoding: 'utf8' },
        )
        if (result.status !== 0) throw new CliError(`logic: could not install wasm-bindgen-cli ${WASM_BINDGEN_VERSION}.\n${tail(result)}`)
      }
    } finally {
      pulse.stop()
    }
    log.ok('logic', label)
    return wasmBindgenPath()
  })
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
