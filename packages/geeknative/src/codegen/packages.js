// @ts-check
import { existsSync } from 'node:fs'
import path from 'node:path'
import { readJson } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'

export const PACKAGES_CONTRACT = 'contracts/packages.json'

/**
 * @typedef {{
 *   id: string,
 *   rust: { crate: string, version: string, sdkCore: string },
 *   npm: { name: string, version: string },
 *   ios: { url: string, from: string, product: string, type: string },
 *   android: { coordinate: string, type: string },
 *   methods: string[],
 *   permissions?: { ios?: { key: string, reason: string }[], android?: string[] },
 *   local?: { package: string, sdkCore: string },
 * }} CapabilityPackage
 */

/**
 * Installed capability packages. A missing file means none.
 * @param {string} root
 * @returns {CapabilityPackage[]}
 */
export function readInstalledPackages(root) {
  const file = path.join(root, PACKAGES_CONTRACT)
  if (!existsSync(file)) return []
  return validatePackages(readJson(file, PACKAGES_CONTRACT))
}

/**
 * @param {any} raw
 * @returns {CapabilityPackage[]}
 */
export function validatePackages(raw) {
  const where = PACKAGES_CONTRACT
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CliError(`${where} must be an object with a "packages" array.`)
  }
  if (!Array.isArray(raw.packages)) {
    throw new CliError(`${where} "packages" must be an array.`)
  }
  /** @type {CapabilityPackage[]} */
  const packages = []
  const seen = new Set()
  for (const entry of raw.packages) {
    const pkg = validatePackage(entry)
    if (seen.has(pkg.id)) throw new CliError(`${where} lists "${pkg.id}" more than once.`)
    seen.add(pkg.id)
    packages.push(pkg)
  }
  return packages
}

/**
 * @param {any} entry
 * @returns {CapabilityPackage}
 */
export function validatePackage(entry) {
  if (!entry || typeof entry !== 'object') {
    throw new CliError('A capability package manifest must be an object.')
  }
  const id = requireString(entry.id, 'id', /^[a-z][a-z0-9_]*$/)
  const rust = entry.rust ?? {}
  const npm = entry.npm ?? {}
  const ios = entry.ios ?? {}
  const android = entry.android ?? {}
  if (!Array.isArray(entry.methods) || entry.methods.some((method) => typeof method !== 'string' || !/^[a-z][a-z0-9_]*$/.test(method))) {
    throw new CliError(`Package "${id}" "methods" must be an array of snake_case names.`)
  }
  const permissions = entry.permissions
  if (permissions !== undefined && (typeof permissions !== 'object' || Array.isArray(permissions))) {
    throw new CliError(`Package "${id}" "permissions" must be an object.`)
  }
  const local = readLocal(entry.local, id)
  return {
    id,
    rust: {
      crate: requireString(rust.crate, `${id} rust.crate`, /^[a-z][a-z0-9-]*$/),
      version: requireVersion(rust.version, `${id} rust.version`),
      sdkCore: requireVersion(rust.sdkCore, `${id} rust.sdkCore`),
    },
    npm: {
      name: requireString(npm.name, `${id} npm.name`, /^(@[a-z0-9][a-z0-9-._]*\/)?[a-z0-9][a-z0-9-._]*$/),
      version: requireVersion(npm.version, `${id} npm.version`),
    },
    ios: {
      url: requireString(ios.url, `${id} ios.url`, /^https:\/\/.+/),
      from: requireVersion(ios.from, `${id} ios.from`),
      product: requireString(ios.product, `${id} ios.product`, /^[A-Z][A-Za-z0-9]*$/),
      type: requireString(ios.type, `${id} ios.type`, /^[A-Z][A-Za-z0-9]*$/),
    },
    android: {
      coordinate: requireString(android.coordinate, `${id} android.coordinate`, /^[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:\d+\.\d+\.\d+$/),
      type: requireString(android.type, `${id} android.type`, /^[a-z][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/),
    },
    methods: [...entry.methods],
    ...(permissions ? { permissions } : {}),
    ...(local ? { local } : {}),
  }
}

/**
 * Optional install-time paths. Absent on a published geeknative.module.json.
 * Both paths are relative to the app root and may climb out of it with `..`.
 * @param {any} value
 * @param {string} id
 * @returns {{ package: string, sdkCore: string } | null}
 */
function readLocal(value, id) {
  if (value === undefined) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CliError(`Package "${id}" "local" must be an object.`)
  }
  return {
    package: requireRelative(value.package, `${id} local.package`),
    sdkCore: requireRelative(value.sdkCore, `${id} local.sdkCore`),
  }
}

/** @param {unknown} value @param {string} label */
function requireRelative(value, label) {
  if (typeof value !== 'string' || !value || /[\n\r\\"]/.test(value) || value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    throw new CliError(`Package field "${label}" must be a relative path.`)
  }
  return value
}

/**
 * POSIX relative path from `fromDir` to `toPath`. Both are relative to the same root and may contain `..`.
 * @param {string} fromDir
 * @param {string} toPath
 */
export function posixRelative(fromDir, toPath) {
  const from = splitRelative(fromDir)
  const to = splitRelative(toPath)
  let shared = 0
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++
  const parts = [...Array(from.length - shared).fill('..'), ...to.slice(shared)]
  return parts.length ? parts.join('/') : '.'
}

/** @param {string} value */
function splitRelative(value) {
  /** @type {string[]} */
  const parts = []
  for (const part of value.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.length && parts.at(-1) !== '..') parts.pop()
      else parts.push('..')
    } else parts.push(part)
  }
  return parts
}

/**
 * @param {unknown} value
 * @param {string} label
 * @param {RegExp} pattern
 */
function requireString(value, label, pattern) {
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new CliError(`Package field "${label}" must match ${pattern}.`)
  }
  return value
}

/**
 * @param {unknown} value
 * @param {string} label
 */
function requireVersion(value, label) {
  return requireString(value, label, /^\d+\.\d+\.\d+$/)
}

/** Web export name for a package id. `location` becomes `locationPlugin`. */
export function hostExportName(id) {
  const camel = id.replace(/_([a-z0-9])/g, (_, char) => char.toUpperCase())
  return `${camel}Plugin`
}
