// @ts-check
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { assertIdentifier } from '../codegen/util.js'
import { CliError } from './log.js'

/** Public per-environment values. The name and the environment are split on `__`. */
export const PUBLIC_PREFIX = 'GEEKNATIVE_PUBLIC_'

/** Always available, even when .env declares no public values. */
export const DEFAULT_ENVIRONMENTS = ['development', 'staging', 'production']

const SCREAMING_SNAKE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * Parses the text of a .env file into a map. The CLI has no dependencies, so this is a small
 * subset of dotenv: KEY=value lines, `#` comments, an optional `export `, and quoted values.
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnv(text) {
  /** @type {Record<string, string>} */
  const env = {}
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim().replace(/^export\s+/, '')
    if (!line || line.startsWith('#')) return
    const equals = line.indexOf('=')
    const key = equals === -1 ? '' : line.slice(0, equals).trim()
    if (!KEY.test(key)) throw new CliError(`.env line ${index + 1} is not KEY=value.`)
    env[key] = parseValue(line.slice(equals + 1).trim())
  })
  return env
}

/** @param {string} value */
function parseValue(value) {
  const quote = value[0]
  if ((quote === '"' || quote === "'") && value.lastIndexOf(quote) > 0) {
    const inner = value.slice(1, value.lastIndexOf(quote))
    // Single quotes are literal. Double quotes understand \n, \" and \\.
    return quote === "'" ? inner : inner.replace(/\\([n"\\])/g, (_, c) => (c === 'n' ? '\n' : c))
  }
  // Unquoted: a " #" starts a trailing comment.
  return value.replace(/\s+#.*$/, '')
}

/**
 * The project's .env, or null when there isn't one.
 * @param {string} root
 * @returns {Record<string, string> | null}
 */
export function readEnvFile(root) {
  return readNamedEnv(root, '.env')
}

/**
 * A named env file at the project root, or null when it is absent.
 * @param {string} root
 * @param {'.env' | '.env.example'} name
 * @returns {Record<string, string> | null}
 */
export function readNamedEnv(root, name) {
  const file = path.join(root, name)
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : null
}

/**
 * `.env.example` first, then `.env` overrides. The rewritten example lists keys with blank values.
 * @param {Record<string, string>} example
 * @param {Record<string, string>} env
 * @returns {Record<string, string>}
 */
export function mergeEnvMaps(example, env) {
  return { ...example, ...env }
}

/**
 * The merged project env: the committed example, overridden by the git-ignored `.env`.
 * @param {string} root
 * @returns {{ entries: Record<string, string>, hasEnvFile: boolean }}
 */
export function readMergedEnv(root) {
  const example = readNamedEnv(root, '.env.example') ?? {}
  const env = readEnvFile(root)
  return { entries: mergeEnvMaps(example, env ?? {}), hasEnvFile: env !== null }
}

/**
 * @typedef {'string' | 'url' | 'boolean' | 'int'} ValueType
 * @typedef {{ type: ValueType, envKey: string, perEnv: Record<string, string | boolean | number> }} ClassifiedValue
 * @typedef {{ envKey: string }} ClassifiedSecret
 * @typedef {{
 *   environments: string[],
 *   values: Record<string, ClassifiedValue>,
 *   secrets: Record<string, ClassifiedSecret>,
 *   secretValues: Record<string, string>,
 *   warnings: string[],
 * }} ClassifiedEnv
 */

/**
 * Splits a merged env map into public per-environment values and secrets.
 * `GEEKNATIVE_*` keys that are not public are rejected. They are build switches, not app values.
 * @param {Record<string, string>} entries
 * @param {{ hasEnvFile?: boolean }} [options]
 * @returns {ClassifiedEnv}
 */
export function classifyEnv(entries, { hasEnvFile = true } = {}) {
  /** @type {Map<string, { envKey: string, perEnv: Record<string, string> }>} */
  const grouped = new Map()
  /** @type {string[]} */
  const extraEnvironments = []
  /** @type {Record<string, ClassifiedSecret>} */
  const secrets = {}
  /** @type {Record<string, string>} */
  const secretValues = {}
  /** @type {string[]} */
  const missingSecrets = []
  /** @type {string[]} */
  const missingPublic = []

  for (const [key, value] of Object.entries(entries)) {
    if (key.startsWith(PUBLIC_PREFIX)) {
      const body = key.slice(PUBLIC_PREFIX.length)
      const split = body.split('__')
      if (split.length !== 2 || !split[0] || !split[1]) {
        throw new CliError(`.env key ${key} must look like ${PUBLIC_PREFIX}<NAME>__<environment>, for example ${PUBLIC_PREFIX}API_BASE_URL__development.`)
      }
      const [rawName, environment] = split
      if (!SCREAMING_SNAKE.test(rawName)) {
        throw new CliError(`.env key ${key} must use a SCREAMING_SNAKE name, like API_BASE_URL.`)
      }
      if (!/^[a-z][a-zA-Z0-9]*$/.test(environment)) {
        throw new CliError(`.env key ${key} has environment "${environment}". Use a lowercase name like development.`)
      }
      const name = camelFromScreaming(rawName)
      assertIdentifier(name, `.env key ${key}`)
      if (!DEFAULT_ENVIRONMENTS.includes(environment) && !extraEnvironments.includes(environment)) extraEnvironments.push(environment)
      const group = grouped.get(name) ?? { envKey: rawName, perEnv: {} }
      if (group.envKey !== rawName) {
        throw new CliError(`.env keys ${PUBLIC_PREFIX}${group.envKey} and ${PUBLIC_PREFIX}${rawName} both become "${name}".`)
      }
      group.perEnv[environment] = value
      grouped.set(name, group)
      continue
    }
    if (key.startsWith('GEEKNATIVE_')) {
      throw new CliError(`.env key ${key} is reserved. Public values use ${PUBLIC_PREFIX}. Set GEEKNATIVE_ENV in the shell or with make ENV=.`)
    }
    if (!SCREAMING_SNAKE.test(key)) {
      throw new CliError(`.env key ${key} must be SCREAMING_SNAKE, like MAPS_API_KEY. Public values use ${PUBLIC_PREFIX}<NAME>__<environment>.`)
    }
    const name = camelFromScreaming(key)
    assertIdentifier(name, `.env key ${key}`)
    if (secrets[name]) throw new CliError(`.env keys "${secrets[name].envKey}" and "${key}" both become "${name}".`)
    secrets[name] = { envKey: key }
    secretValues[name] = value
    if (!value) missingSecrets.push(key)
  }

  const environments = [...DEFAULT_ENVIRONMENTS, ...extraEnvironments.sort()]
  /** @type {Record<string, ClassifiedValue>} */
  const values = {}
  for (const [name, group] of grouped) {
    const missing = environments.filter((environment) => group.perEnv[environment] === undefined)
    if (missing.length) {
      throw new CliError(
        `.env key ${PUBLIC_PREFIX}${group.envKey} is missing a value for ${missing.map((environment) => `"${environment}"`).join(', ')}. Every public value needs every environment.`,
      )
    }
    /** @type {Record<string, string | boolean | number>} */
    const perEnv = {}
    const kinds = new Set()
    for (const environment of environments) {
      const kind = valueKind(group.perEnv[environment])
      kinds.add(kind.kind)
      perEnv[environment] = kind.value
    }
    if (kinds.size > 1) {
      throw new CliError(
        `.env key ${PUBLIC_PREFIX}${group.envKey} has mixed types across environments. Use the same kind of value for each one: string, absolute URL, true/false, or a whole number.`,
      )
    }
    values[name] = { type: /** @type {ValueType} */ ([...kinds][0]), envKey: group.envKey, perEnv }
    for (const environment of environments) {
      if (group.perEnv[environment] === '') missingPublic.push(`${PUBLIC_PREFIX}${group.envKey}__${environment}`)
    }
  }

  /** @type {string[]} */
  const warnings = []
  if (missingPublic.length) {
    const empty = `${missingPublic.join(', ')} ${missingPublic.length === 1 ? 'is' : 'are'} empty in AppConfig`
    warnings.push(
      hasEnvFile
        ? `.env lacks ${missingPublic.join(', ')}: ${empty}.`
        : `.env is missing: ${empty}. Copy .env.example to .env and fill it in.`,
    )
  }
  if (missingSecrets.length) {
    const empty = `${missingSecrets.join(', ')} ${missingSecrets.length === 1 ? 'is' : 'are'} empty in AppSecrets`
    warnings.push(
      hasEnvFile
        ? `.env lacks ${missingSecrets.join(', ')}: ${empty}.`
        : `.env is missing: ${empty}. Copy .env.example to .env and fill it in.`,
    )
  }
  return { environments, values, secrets, secretValues, warnings }
}

/**
 * Classifies the project's merged env files.
 * @param {string} root
 * @returns {ClassifiedEnv}
 */
export function readProjectEnv(root) {
  const { entries, hasEnvFile } = readMergedEnv(root)
  return classifyEnv(entries, { hasEnvFile })
}

/** @param {string} screaming */
function camelFromScreaming(screaming) {
  return screaming
    .split('_')
    .map((part, index) => {
      const lower = part.toLowerCase()
      return index === 0 ? lower : lower[0].toUpperCase() + lower.slice(1)
    })
    .join('')
}

/**
 * @param {string} value
 * @returns {{ kind: ValueType, value: string | boolean | number }}
 */
function valueKind(value) {
  if (/^(true|false)$/i.test(value)) return { kind: 'boolean', value: value.toLowerCase() === 'true' }
  if (/^-?(0|[1-9]\d*)$/.test(value)) return { kind: 'int', value: Number(value) }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && URL.canParse(value) && !/\s/.test(value)) return { kind: 'url', value }
  return { kind: 'string', value }
}

/**
 * The entries of the project's .env that the real environment doesn't already set, for passing
 * to a child process (the web dev server and build). The real environment wins, as in dotenv.
 * @param {string} root
 * @returns {Record<string, string>}
 */
export function dotenvForChild(root) {
  /** @type {Record<string, string>} */
  const entries = {}
  for (const [key, value] of Object.entries(readEnvFile(root) ?? {})) {
    if (process.env[key] === undefined) entries[key] = value
  }
  return entries
}

/**
 * The environment `check` and `run` should build, from GEEKNATIVE_ENV. Undefined means "use the
 * defaults": development for debug builds and production for release builds.
 * @param {string[]} environments the names discovered from .env, plus development, staging, and production
 * @returns {string | undefined}
 */
export function requestedEnvironment(environments) {
  const requested = process.env.GEEKNATIVE_ENV
  if (!requested) return undefined
  if (!environments.includes(requested)) {
    throw new CliError(`GEEKNATIVE_ENV is "${requested}". .env declares: ${environments.join(', ')}.`)
  }
  return requested
}
