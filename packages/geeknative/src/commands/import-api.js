// @ts-check
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { apiOutputs } from '../codegen/api.js'
import { API_IMPORT_NOTE } from '../codegen/api/rust.js'
import { readDroppedApi } from '../codegen/api/load.js'
import { readApp } from '../codegen/app.js'
import { CliError, log } from '../lib/log.js'
import { LOGIC_LIB, LOGIC_SERVICES, LOGIC_SERVICES_RS, LOGIC_WORKSPACE_CARGO } from '../logic/layout.js'

/**
 * Turns a dropped OpenAPI 3.1 document into Rust modules under the services crate.
 * The JSON is the input. The Rust is the source after this command.
 * @param {string} root
 * @param {string | undefined} spec a file or a directory of task slices; omitted looks for openapi.json
 */
export function importApi(root, spec) {
  if (existsSync(path.join(root, 'contracts', 'app.json')) && readApp(root).logic === 'native') {
    throw new CliError(`import-api writes into ${LOGIC_SERVICES}/src, and this project uses "logic": "native".`)
  }
  if (!existsSync(path.join(root, LOGIC_WORKSPACE_CARGO))) {
    throw new CliError(`import-api writes into ${LOGIC_SERVICES}/src, and this project has no ${LOGIC_WORKSPACE_CARGO}.`)
  }
  const file = resolveSpec(root, spec)
  const app = readApp(root)
  const api = readDroppedApi(file, { title: app.name, version: app.version })
  const outputs = apiOutputs(api, { includeClient: true })
  for (const output of outputs) {
    const dest = path.join(root, output.path)
    mkdirSync(path.dirname(dest), { recursive: true })
    writeFileSync(dest, String(output.content))
    log.step('import', output.path)
  }
  removeStaleApiFiles(root, outputs.map((output) => output.path))
  ensureApiModule(root)
  log.ok('import', `HTTP calls are in ${LOGIC_SERVICES}/src/api. Set apiBaseUrl, then run make gen.`)
}

/**
 * @param {string} root
 * @param {string | undefined} spec
 */
function resolveSpec(root, spec) {
  if (spec) {
    const file = path.resolve(spec)
    if (!existsSync(file)) throw new CliError(`No OpenAPI document at ${spec}.`)
    return file
  }
  for (const relative of ['openapi.json', path.join('contracts', 'openapi.json')]) {
    const file = path.join(root, relative)
    if (existsSync(file)) return file
  }
  throw new CliError(
    'Usage: geeknative import-api <openapi.json>\nDrop an OpenAPI 3.1 document (or a directory of task files) and pass its path.',
  )
}

/**
 * Deletes generated API files from an earlier layout when they still carry the import banner.
 * A file without the banner was edited by hand and stays.
 * @param {string} root
 * @param {string[]} written repo-relative paths this import just wrote
 */
function removeStaleApiFiles(root, written) {
  const apiDir = path.join(root, LOGIC_SERVICES, 'src', 'api')
  if (!existsSync(apiDir)) return
  const keep = new Set(written.map((relative) => path.normalize(relative)))
  for (const file of walkFiles(apiDir)) {
    const relative = path.relative(root, file).split(path.sep).join('/')
    if (keep.has(path.normalize(relative))) continue
    if (!readFileSync(file, 'utf8').includes(API_IMPORT_NOTE)) continue
    rmSync(file)
    log.step('import', `removed ${relative}`)
  }
}

/** @param {string} dir @returns {string[]} */
function walkFiles(dir) {
  /** @type {string[]} */
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walkFiles(full))
    else if (entry.isFile()) files.push(full)
  }
  return files
}

/** Declares `pub mod api` in services and re-exports it from the app crate. @param {string} root */
function ensureApiModule(root) {
  const services = path.join(root, LOGIC_SERVICES_RS)
  if (!existsSync(services)) throw new CliError(`${LOGIC_SERVICES_RS} is missing.`)
  const servicesSource = readFileSync(services, 'utf8')
  if (!/^\s*pub mod api\s*;/m.test(servicesSource)) {
    const next = servicesSource.endsWith('\n') ? `${servicesSource}pub mod api;\n` : `${servicesSource}\npub mod api;\n`
    writeFileSync(services, next)
    log.step('import', LOGIC_SERVICES_RS)
  }
  const lib = path.join(root, LOGIC_LIB)
  if (!existsSync(lib)) throw new CliError(`${LOGIC_LIB} is missing.`)
  const source = readFileSync(lib, 'utf8')
  if (/^\s*pub use services::api\s*;/m.test(source)) return
  const line = 'pub use services::api;\n'
  writeFileSync(lib, source.endsWith('\n') ? `${source}${line}` : `${source}\n${line}`)
  log.step('import', LOGIC_LIB)
}
