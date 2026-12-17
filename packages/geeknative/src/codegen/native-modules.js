// @ts-check
import { existsSync } from 'node:fs'
import path from 'node:path'
import { readJson } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'

export const NATIVE_MODULES_CONTRACT = 'contracts/native-modules.json'

const RESERVED_NAMES = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'default', 'dyn', 'else', 'enum',
  'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut',
  'pub', 'ref', 'return', 'self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe',
  'use', 'where', 'while',
])

/**
 * Normalizes a native module function name (kebab-case, snake_case, or camelCase)
 * into `{ snake, camel, pascal }`.
 * @param {string} raw
 * @returns {{ snake: string, camel: string, pascal: string }}
 */
export function normalizeNativeModuleName(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new CliError('Usage: geeknative native-module <function-name>')
  }
  const snake = raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/-/g, '_')
    .toLowerCase()

  if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(snake)) {
    throw new CliError(
      `Invalid native module function name "${raw}". Use letters, numbers, and hyphens or underscores (for example: "vibrate" or "get-battery-level").`,
    )
  }
  if (RESERVED_NAMES.has(snake)) {
    throw new CliError(`"${snake}" is a reserved Rust keyword and cannot be used as a native module function name.`)
  }
  const parts = snake.split('_')
  const pascal = parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('')
  const camel = pascal[0].toLowerCase() + pascal.slice(1)
  return { snake, camel, pascal }
}

/**
 * Reads optional `contracts/native-modules.json`. Returns `[]` when absent.
 * @param {string} root
 * @returns {string[]}
 */
export function readNativeModules(root) {
  const file = path.join(root, NATIVE_MODULES_CONTRACT)
  if (!existsSync(file)) return []
  return validateNativeModules(readJson(file, NATIVE_MODULES_CONTRACT))
}

/**
 * Validates `contracts/native-modules.json` and returns the ordered list of `snake_case` function names.
 * @param {any} data
 * @returns {string[]}
 */
export function validateNativeModules(data) {
  const where = NATIVE_MODULES_CONTRACT
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new CliError(`${where} must be a JSON object with a "modules" array.`)
  }
  if (!Array.isArray(data.modules)) {
    throw new CliError(`${where} "modules" must be an array of function names.`)
  }
  /** @type {string[]} */
  const out = []
  const seen = new Set()
  for (const entry of data.modules) {
    if (typeof entry !== 'string') {
      throw new CliError(`${where} "modules" entries must be strings.`)
    }
    const { snake } = normalizeNativeModuleName(entry)
    if (snake !== entry) {
      throw new CliError(`${where} "modules" entry "${entry}" must be snake_case ("${snake}").`)
    }
    if (seen.has(snake)) {
      throw new CliError(`${where} "modules" lists "${snake}" more than once.`)
    }
    seen.add(snake)
    out.push(snake)
  }
  return out
}
