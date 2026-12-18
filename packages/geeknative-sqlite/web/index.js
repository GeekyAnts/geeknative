const memoryFiles = new Map()
const opened = new Map()
const statements = new Map()
let nextStatement = 0
let enginePromise = null
let queue = Promise.resolve()

/**
 * Host plugin for `geeknative_sqlite`. One function, same JSON envelope as a native module.
 * The database bytes stay in memory and are written to IndexedDB when the browser has it.
 * Node keeps those bytes in a module map so a later open sees the same file.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export function sqlitePlugin(method, payloadJson) {
  const run = queue.then(() => dispatch(method, payloadJson))
  queue = run.then(() => undefined, () => undefined)
  return run
}

/**
 * @param {string} method
 * @param {string} payloadJson
 */
async function dispatch(method, payloadJson) {
  try {
    switch (method) {
      case 'open': {
        const payload = parse(payloadJson)
        await open(databaseName(payload))
        return ok(null)
      }
      case 'close': {
        const payload = parse(payloadJson)
        await close(databaseName(payload))
        return ok(null)
      }
      case 'delete_database': {
        const payload = parse(payloadJson)
        await deleteDatabase(databaseName(payload))
        return ok(null)
      }
      case 'exec': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        runExec(db, sourceOf(payload))
        return ok(null)
      }
      case 'run': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        return ok(runSql(db, sourceOf(payload), paramsOf(payload)))
      }
      case 'get_first': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        const rows = query(db, sourceOf(payload), paramsOf(payload))
        return ok(rows[0] ?? null)
      }
      case 'get_all': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        return ok(query(db, sourceOf(payload), paramsOf(payload)))
      }
      case 'prepare': {
        const payload = parse(payloadJson)
        const name = databaseName(payload)
        const db = await database(name)
        return ok(prepare(name, db, sourceOf(payload)))
      }
      case 'execute': {
        const payload = parse(payloadJson)
        return ok(execute(statementId(payload), paramsOf(payload)))
      }
      case 'finalize': {
        const payload = parse(payloadJson)
        finalize(statementId(payload))
        return ok(null)
      }
      case 'begin': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        runExec(db, 'BEGIN IMMEDIATE')
        return ok(null)
      }
      case 'commit': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        runExec(db, 'COMMIT')
        return ok(null)
      }
      case 'rollback': {
        const payload = parse(payloadJson)
        const db = await database(databaseName(payload))
        runExec(db, 'ROLLBACK')
        return ok(null)
      }
      default:
        return err('method_not_found', `Unknown sqlite method '${method}'`)
    }
  } catch (error) {
    if (error instanceof SqliteError) return err(error.code, error.message)
    return err('sqlite_error', error instanceof Error ? error.message : String(error))
  }
}

class SqliteError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** @param {string} payloadJson */
function parse(payloadJson) {
  /** @type {unknown} */
  let payload
  try {
    payload = payloadJson ? JSON.parse(payloadJson) : {}
  } catch {
    throw new SqliteError('sqlite_error', 'payload is not JSON')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new SqliteError('sqlite_error', 'payload must be an object')
  }
  return /** @type {Record<string, unknown>} */ (payload)
}

/** @param {Record<string, unknown>} payload */
function databaseName(payload) {
  const name = payload.database
  if (typeof name !== 'string' || !validName(name)) {
    throw new SqliteError('invalid_database_name', `Invalid database name '${String(name)}'`)
  }
  return name
}

/** @param {string} name */
function validName(name) {
  return name.length > 0
    && name !== '.'
    && !name.includes('/')
    && !name.includes('\\')
    && !name.includes('..')
    && !name.includes('\0')
}

/** @param {Record<string, unknown>} payload */
function sourceOf(payload) {
  if (typeof payload.source !== 'string') throw new SqliteError('sqlite_error', 'source must be a string')
  return payload.source
}

/** @param {Record<string, unknown>} payload */
function paramsOf(payload) {
  if (payload.params === undefined || payload.params === null) return []
  if (Array.isArray(payload.params) || typeof payload.params === 'object') return payload.params
  throw new SqliteError('sqlite_error', 'params must be an array or an object')
}

/** @param {Record<string, unknown>} payload */
function statementId(payload) {
  if (typeof payload.statement !== 'string' || payload.statement.length === 0) {
    throw new SqliteError('sqlite_error', 'statement must be a string')
  }
  return payload.statement
}

async function engine() {
  if (!enginePromise) {
    enginePromise = initEngine().catch((error) => {
      enginePromise = null
      const message = error instanceof Error ? error.message : String(error)
      throw new SqliteError('sqlite_unavailable', message)
    })
  }
  return enginePromise
}

async function initEngine() {
  const imported = await import('sql.js')
  const initSqlJs = /** @type {(options?: { wasmBinary?: Uint8Array | ArrayBuffer }) => Promise<{ Database: new (data?: Uint8Array) => SqlDatabase }>} */ (
    imported.default ?? imported
  )
  const wasmBinary = await loadWasm()
  return initSqlJs({ wasmBinary })
}

async function loadWasm() {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const { createRequire } = await import('node:module')
    const { readFileSync } = await import('node:fs')
    const require = createRequire(import.meta.url)
    return readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))
  }
  const { default: wasmUrl } = await import('./wasm-url.js')
  const response = await fetch(wasmUrl)
  if (!response.ok) throw new Error(`Could not load sql.js (${response.status})`)
  return response.arrayBuffer()
}

/** @param {string} name */
async function open(name) {
  if (opened.has(name)) return
  const SQL = await engine()
  const existing = await readFile(name)
  const db = existing ? new SQL.Database(existing) : new SQL.Database()
  opened.set(name, db)
}

/** @param {string} name */
async function database(name) {
  const db = opened.get(name)
  if (!db) throw new SqliteError('database_not_open', `Database '${name}' is not open`)
  return db
}

/** @param {string} name */
async function close(name) {
  const db = opened.get(name)
  if (!db) throw new SqliteError('database_not_open', `Database '${name}' is not open`)
  freeStatements(name)
  const bytes = db.export()
  db.close()
  opened.delete(name)
  await writeFile(name, bytes)
}

/** @param {string} name */
async function deleteDatabase(name) {
  const db = opened.get(name)
  if (db) {
    freeStatements(name)
    db.close()
    opened.delete(name)
  }
  await removeFile(name)
}

/** @param {SqlDatabase} db @param {string} source */
function runExec(db, source) {
  if (source.trim() === '') return
  try {
    db.run(source)
  } catch (error) {
    throw new SqliteError('sqlite_error', error instanceof Error ? error.message : String(error))
  }
}

/** @param {SqlDatabase} db @param {string} source @param {unknown} params */
function runSql(db, source, params) {
  const stmt = prepareOne(db, source)
  try {
    bindStatement(stmt, params)
    while (stmt.step()) {}
  } finally {
    stmt.free()
  }
  return readMeta(db)
}

/** @param {SqlDatabase} db @param {string} source @param {unknown} params */
function query(db, source, params) {
  const stmt = prepareOne(db, source)
  try {
    bindStatement(stmt, params)
    /** @type {Record<string, unknown>[]} */
    const rows = []
    while (stmt.step()) rows.push(normalizeRow(stmt.getAsObject()))
    return rows
  } finally {
    stmt.free()
  }
}

/** @param {string} name @param {SqlDatabase} db @param {string} source */
function prepare(name, db, source) {
  const stmt = prepareOne(db, source)
  nextStatement += 1
  const id = `s${nextStatement}`
  statements.set(id, { database: name, db, stmt })
  return { statement: id }
}

/** @param {string} id @param {unknown} params */
function execute(id, params) {
  const entry = statements.get(id)
  if (!entry || !opened.has(entry.database)) {
    throw new SqliteError('sqlite_error', `Unknown statement '${id}'`)
  }
  entry.stmt.reset()
  bindStatement(entry.stmt, params)
  /** @type {Record<string, unknown>[]} */
  const rows = []
  while (entry.stmt.step()) rows.push(normalizeRow(entry.stmt.getAsObject()))
  return { ...readMeta(entry.db), rows }
}

/** @param {string} id */
function finalize(id) {
  const entry = statements.get(id)
  if (!entry) throw new SqliteError('sqlite_error', `Unknown statement '${id}'`)
  entry.stmt.free()
  statements.delete(id)
}

/** @param {string} name */
function freeStatements(name) {
  for (const [id, entry] of statements) {
    if (entry.database !== name) continue
    entry.stmt.free()
    statements.delete(id)
  }
}

/** @param {SqlDatabase} db @param {string} source */
function prepareOne(db, source) {
  try {
    return db.prepare(source)
  } catch (error) {
    throw new SqliteError('sqlite_error', error instanceof Error ? error.message : String(error))
  }
}

/** @param {SqlStatement} stmt @param {unknown} params */
function bindStatement(stmt, params) {
  const encoded = encodeParams(params)
  const present = Array.isArray(encoded) ? encoded.length > 0 : Object.keys(encoded).length > 0
  if (!present) return
  try {
    stmt.bind(encoded)
  } catch (error) {
    throw new SqliteError('sqlite_error', error instanceof Error ? error.message : String(error))
  }
}

/** @param {unknown} params */
function encodeParams(params) {
  if (Array.isArray(params)) return params.map(encodeBind)
  if (params && typeof params === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const [key, value] of Object.entries(params)) out[key] = encodeBind(value)
    return out
  }
  throw new SqliteError('sqlite_error', 'params must be an array or an object')
}

/** @param {unknown} value */
function encodeBind(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number' || typeof value === 'string') return value
  if (isBlob(value)) return bytesFromBase64(value.base64)
  throw new SqliteError('sqlite_error', 'unsupported bind value')
}

/** @param {unknown} value */
function isBlob(value) {
  return Boolean(value)
    && typeof value === 'object'
    && !Array.isArray(value)
    && /** @type {{ type?: unknown, base64?: unknown }} */ (value).type === 'blob'
    && typeof /** @type {{ base64?: unknown }} */ (value).base64 === 'string'
}

/** @param {string} base64 */
function bytesFromBase64(base64) {
  const binary = globalThis.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** @param {Uint8Array} bytes */
function base64FromBytes(bytes) {
  const chunk = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return globalThis.btoa(binary)
}

/** @param {Record<string, unknown>} row */
function normalizeRow(row) {
  /** @type {Record<string, unknown>} */
  const out = {}
  for (const [key, value] of Object.entries(row)) out[key] = normalizeValue(value)
  return out
}

/** @param {unknown} value */
function normalizeValue(value) {
  if (value instanceof Uint8Array) return { type: 'blob', base64: base64FromBytes(value) }
  return value === undefined ? null : value
}

/** @param {SqlDatabase} db */
function readMeta(db) {
  let result
  try {
    result = db.exec('SELECT last_insert_rowid(), changes()')
  } catch (error) {
    throw new SqliteError('sqlite_error', error instanceof Error ? error.message : String(error))
  }
  const values = result[0]?.values?.[0]
  if (!values) throw new SqliteError('sqlite_error', 'could not read last_insert_rowid')
  return { last_insert_row_id: values[0], changes: values[1] }
}

/** @param {string} name */
async function readFile(name) {
  if (!idbAvailable()) {
    const bytes = memoryFiles.get(name)
    return bytes ? new Uint8Array(bytes) : null
  }
  const store = await openStore()
  try {
    const value = await requestResult(store.transaction('databases', 'readonly').objectStore('databases').get(name))
    return value ? new Uint8Array(/** @type {ArrayBuffer | Uint8Array} */ (value)) : null
  } finally {
    store.close()
  }
}

/** @param {string} name @param {Uint8Array} bytes */
async function writeFile(name, bytes) {
  const copy = new Uint8Array(bytes)
  if (!idbAvailable()) {
    memoryFiles.set(name, copy)
    return
  }
  const store = await openStore()
  try {
    await requestResult(store.transaction('databases', 'readwrite').objectStore('databases').put(copy, name))
  } finally {
    store.close()
  }
}

/** @param {string} name */
async function removeFile(name) {
  if (!idbAvailable()) {
    memoryFiles.delete(name)
    return
  }
  const store = await openStore()
  try {
    await requestResult(store.transaction('databases', 'readwrite').objectStore('databases').delete(name))
  } finally {
    store.close()
  }
}

function idbAvailable() {
  return typeof indexedDB !== 'undefined'
}

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('geeknative-sqlite', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('databases')) db.createObjectStore('databases')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'))
  })
}

/** @param {IDBRequest} request */
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

/** @param {unknown} data */
function ok(data) {
  return JSON.stringify({ ok: true, data })
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}

/**
 * @typedef {{
 *   run: (sql: string) => void,
 *   exec: (sql: string) => { values: unknown[][] }[],
 *   prepare: (sql: string) => SqlStatement,
 *   export: () => Uint8Array,
 *   close: () => void,
 * }} SqlDatabase
 */

/**
 * @typedef {{
 *   bind: (params: unknown) => void,
 *   step: () => boolean,
 *   getAsObject: () => Record<string, unknown>,
 *   reset: () => void,
 *   free: () => void,
 * }} SqlStatement
 */
