// @ts-check
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { readJson } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'
import {
  normalizeConsistency as normalizeSchemaConsistency,
  normalizeLogic as normalizeSchemaLogic,
  normalizePlatforms as normalizeSchemaPlatforms,
  parseLogicFlag as parseSchemaLogicFlag,
  parsePlatformsFlag as parseSchemaPlatformsFlag,
  PLATFORM_IDS,
} from '../lib/create-schema.js'
import { normalizeNativeModuleName } from './native-modules.js'
import { hostExportName, readInstalledPackages } from './packages.js'
import { banner, kotlinString, OUT, swiftString, xcodeJson } from './util.js'

export { PLATFORM_IDS }

/**
 * @typedef {import('../lib/create-schema.js').PlatformId} PlatformId
 * @typedef {import('../lib/create-schema.js').ConsistencyLevel} ConsistencyLevel
 * @typedef {import('../lib/create-schema.js').LogicMode} LogicMode
 * @typedef {'default' | 'portrait' | 'landscape'} Orientation
 * @typedef {'automatic' | 'light' | 'dark'} UserInterfaceStyle
 * @typedef {'contain' | 'cover'} SplashResizeMode
 * @typedef {'resize' | 'pan'} KeyboardMode
 * @typedef {{ scheme?: string, host?: string, pathPrefix?: string, mimeType?: string }} IntentData
 * @typedef {{ action: string, categories: string[], data: IntentData[], autoVerify: boolean }} IntentFilter
 * @typedef {{
 *   image: string,
 *   imageSet: boolean,
 *   ios: string,
 *   iosSet: boolean,
 *   android: string,
 *   androidSet: boolean,
 *   foreground: string,
 *   foregroundSet: boolean,
 *   background: string,
 *   backgroundSet: boolean,
 *   monochrome: string,
 *   monochromeSet: boolean,
 *   favicon: string | null,
 * }} IconSources
 * @typedef {{
 *   name: string,
 *   id: string,
 *   version: string,
 *   build: number,
 *   defaultLocale: string,
 *   consistency: ConsistencyLevel,
 *   description: string | null,
 *   schemes: string[],
 *   orientation: Orientation,
 *   userInterfaceStyle: UserInterfaceStyle,
 *   splash: { image: string | null, resizeMode: SplashResizeMode },
 *   icon: IconSources,
 *   ios: {
 *     bundleIdentifier: string,
 *     buildNumber: number,
 *     deploymentTarget: string,
 *     infoPlist: Record<string, unknown>,
 *     entitlements: Record<string, unknown>,
 *     googleServicesFile: string | null,
 *   },
 *   android: {
 *     package: string,
 *     versionCode: number,
 *     minSdkVersion: number,
 *     targetSdkVersion: number,
 *     permissions: string[],
 *     blockedPermissions: string[],
 *     allowBackup: boolean,
 *     softwareKeyboardLayoutMode: KeyboardMode,
 *     intentFilters: IntentFilter[],
 *     googleServicesFile: string | null,
 *   },
 *   web: {
 *     name: string,
 *     lang: string,
 *     shortName: string,
 *     description: string | null,
 *     display: 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser' | null,
 *     startUrl: string | null,
 *     scope: string | null,
 *     dir: 'auto' | 'ltr' | 'rtl' | null,
 *     manifest: boolean,
 *   },
 *   platforms: PlatformId[],
 *   logic: LogicMode,
 *   sdks: string[],
 * }} AppIdentity
 * @typedef {{ path: string, content: string | Buffer }} Output
 */

const WHERE = 'contracts/app.json'
const REVERSE_DNS = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/
const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*$/
const ASSET_PNG = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*\.png$/
const PLIST_KEY = /^[A-Za-z0-9_.-]+$/
const WEB_PATH = /^\/[^\s]*$/

const TOP_KEYS = new Set([
  'name', 'id', 'version', 'build', 'defaultLocale', 'consistency', 'description', 'scheme',
  'orientation', 'userInterfaceStyle', 'splash', 'icon', 'ios', 'android', 'web', 'platforms', 'logic', 'sdks',
])

/** @param {string} root @returns {AppIdentity} */
export function readApp(root) {
  const known = readInstalledPackages(root).map((pkg) => pkg.id)
  return validateApp(readJson(path.join(root, 'contracts', 'app.json'), WHERE), known)
}

/**
 * Checks an app identity and fills in defaults. Throws a CliError describing the first problem.
 * @param {any} app
 * @returns {AppIdentity}
 */
export function validateApp(app, knownSdks = []) {
  if (!app || typeof app !== 'object' || Array.isArray(app)) {
    throw new CliError(`${WHERE} must be a JSON object.`)
  }
  unknownKeys(app, TOP_KEYS, WHERE)
  const name = displayName(app.name, `${WHERE} "name"`)
  const id = bundleId(app.id, `${WHERE} "id"`, 'the iOS bundle ID and Android application ID')
  if (typeof app.version !== 'string' || !/^\d+(\.\d+){0,2}$/.test(app.version)) {
    throw new CliError(`${WHERE} "version" must look like "1.0.0".`)
  }
  const build = wholeNumber(app.build, `${WHERE} "build"`, 1)
  const defaultLocale = app.defaultLocale ?? 'en'
  localeCode(defaultLocale, `${WHERE} "defaultLocale"`)
  const consistency = normalizeSchemaConsistency(app.consistency, WHERE, CliError)
  const description = app.description === undefined ? null : prose(app.description, `${WHERE} "description"`)
  const schemes = schemesOf(app.scheme, `${WHERE} "scheme"`)
  const orientation = oneOf(app.orientation, ['default', 'portrait', 'landscape'], `${WHERE} "orientation"`, 'default')
  const userInterfaceStyle = oneOf(
    app.userInterfaceStyle,
    ['automatic', 'light', 'dark'],
    `${WHERE} "userInterfaceStyle"`,
    'automatic',
  )
  const splash = splashOf(app.splash)
  const icon = iconOf(app.icon)
  const ios = iosOf(app.ios, { id, build })
  const android = androidOf(app.android, { id, build })
  const web = webOf(app.web, { name, description, defaultLocale })
  if (schemes.length && Object.hasOwn(ios.infoPlist, 'CFBundleURLTypes')) {
    throw new CliError(`${WHERE} "scheme" sets CFBundleURLTypes. Remove that key from "ios"."infoPlist".`)
  }
  if (userInterfaceStyle !== 'automatic' && Object.hasOwn(ios.infoPlist, 'UIUserInterfaceStyle')) {
    throw new CliError(`${WHERE} "userInterfaceStyle" sets UIUserInterfaceStyle. Remove that key from "ios"."infoPlist".`)
  }
  const platforms = normalizePlatforms(app.platforms, WHERE)
  const logic = normalizeLogic(app.logic, WHERE)
  const rawSdks = app.sdks ?? []
  if (!Array.isArray(rawSdks) || rawSdks.some((sdk) => typeof sdk !== 'string')) {
    throw new CliError(`${WHERE} "sdks", when given, must be an array of package ids installed with \`geeknative add-package\`.`)
  }
  for (const sdk of rawSdks) {
    if (!knownSdks.includes(sdk)) {
      throw new CliError(`${WHERE} "sdks" lists "${sdk}", which is not installed. Run \`geeknative add-package\`.`)
    }
  }
  const seenSdks = new Set()
  for (const sdk of rawSdks) {
    if (seenSdks.has(sdk)) throw new CliError(`${WHERE} "sdks" lists "${sdk}" more than once.`)
    seenSdks.add(sdk)
  }
  return {
    name,
    id,
    version: app.version,
    build,
    defaultLocale,
    consistency,
    description,
    schemes,
    orientation,
    userInterfaceStyle,
    splash,
    icon,
    ios,
    android,
    web,
    platforms,
    logic,
    sdks: rawSdks,
  }
}

/**
 * Checks a platform list and returns it in canonical order.
 * A missing list means all three, so projects created before the field existed stay unchanged.
 * @param {unknown} value
 * @param {string} [where]
 * @returns {PlatformId[]}
 */
export function normalizePlatforms(value, where = 'contracts/app.json') {
  return normalizeSchemaPlatforms(value, where, CliError)
}

/**
 * Parses `--platforms ios,web`.
 * @param {string} text
 * @returns {PlatformId[]}
 */
export function parsePlatformsFlag(text) {
  return parseSchemaPlatformsFlag(text, CliError)
}

/**
 * A missing field means shared, so a project created before the field existed keeps its crate.
 * @param {unknown} value
 * @param {string} [where]
 * @returns {LogicMode}
 */
export function normalizeLogic(value, where = 'contracts/app.json') {
  return normalizeSchemaLogic(value, where, CliError)
}

/** Parses `--logic native` or `--logic shared`. @param {string} text @returns {LogicMode} */
export function parseLogicFlag(text) {
  return parseSchemaLogicFlag(text, CliError)
}

/** @param {Record<string, unknown>} value @param {Set<string>} allowed @param {string} where */
function unknownKeys(value, allowed, where) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new CliError(`${where} has an unknown key "${key}".`)
  }
}

/** @param {unknown} value @param {string} where @returns {Record<string, unknown>} */
function plainObject(value, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CliError(`${where} must be an object.`)
  return /** @type {Record<string, unknown>} */ (value)
}

/** @param {unknown} value @param {string} where */
function displayName(value, where) {
  if (typeof value !== 'string' || !value.trim() || /[\n$]|\/\//.test(value)) {
    throw new CliError(`${where} must be a non-empty display name without "$", "//" or line breaks.`)
  }
  return value.trim()
}

/** @param {unknown} value @param {string} where */
function prose(value, where) {
  if (typeof value !== 'string' || !value.trim() || /[\n\r]/.test(value)) {
    throw new CliError(`${where} must be a single line of text.`)
  }
  return value.trim()
}

/** @param {unknown} value @param {string} where @param {string} role */
function bundleId(value, where, role) {
  if (typeof value !== 'string' || !REVERSE_DNS.test(value)) {
    throw new CliError(`${where} must be a reverse-DNS identifier like "com.acme.notes" (${role}).`)
  }
  return value
}

/** @param {unknown} value @param {string} where */
function localeCode(value, where) {
  if (typeof value !== 'string' || !LOCALE.test(value)) {
    throw new CliError(`${where} must be a language code like "en" or "pt-BR".`)
  }
}

/** @param {unknown} value @param {string} where @param {number} min */
function wholeNumber(value, where, min) {
  if (!Number.isInteger(value) || /** @type {number} */ (value) < min) {
    throw new CliError(`${where} must be a whole number of ${min} or more.`)
  }
  return /** @type {number} */ (value)
}

/**
 * @template {string} T
 * @param {unknown} value
 * @param {T[]} allowed
 * @param {string} where
 * @param {T | null} fallback
 * @returns {T}
 */
function oneOf(value, allowed, where, fallback) {
  if (value === undefined && fallback !== null) return fallback
  if (typeof value !== 'string' || !allowed.includes(/** @type {T} */ (value))) {
    throw new CliError(`${where} must be ${allowed.map((item) => `"${item}"`).join(' or ')}.`)
  }
  return /** @type {T} */ (value)
}

/** @param {unknown} value @param {string} where @returns {string[]} */
function schemesOf(value, where) {
  if (value === undefined) return []
  const list = Array.isArray(value) ? value : [value]
  if (!list.length) throw new CliError(`${where} must be a URL scheme like "myapp", or a list of them.`)
  return list.map((item, index) => {
    const at = Array.isArray(value) ? `${where}[${index}]` : where
    if (typeof item !== 'string' || !SCHEME.test(item)) {
      throw new CliError(`${at} must be a URL scheme like "myapp".`)
    }
    return item
  })
}

/** @param {unknown} value @returns {{ image: string | null, resizeMode: SplashResizeMode }} */
function splashOf(value) {
  if (value === undefined) return { image: null, resizeMode: 'contain' }
  const splash = plainObject(value, `${WHERE} "splash"`)
  unknownKeys(splash, new Set(['image', 'resizeMode']), `${WHERE} "splash"`)
  return {
    image: splash.image === undefined ? null : assetPng(splash.image, `${WHERE} "splash"."image"`),
    resizeMode: oneOf(splash.resizeMode, ['contain', 'cover'], `${WHERE} "splash"."resizeMode"`, 'contain'),
  }
}

/** @param {unknown} value @returns {IconSources} */
function iconOf(value) {
  /** @type {IconSources} */
  const icon = {
    image: 'icon.png',
    imageSet: false,
    ios: 'icon.png',
    iosSet: false,
    android: 'icon.png',
    androidSet: false,
    foreground: 'android/foreground.png',
    foregroundSet: false,
    background: 'android/background.png',
    backgroundSet: false,
    monochrome: 'android/monochrome.png',
    monochromeSet: false,
    favicon: null,
  }
  if (value === undefined) return icon
  const raw = plainObject(value, `${WHERE} "icon"`)
  unknownKeys(raw, new Set(['image', 'ios', 'android', 'web']), `${WHERE} "icon"`)
  if (raw.image !== undefined) {
    icon.image = assetPng(raw.image, `${WHERE} "icon"."image"`)
    icon.imageSet = true
  }
  if (raw.ios !== undefined) {
    const ios = plainObject(raw.ios, `${WHERE} "icon"."ios"`)
    unknownKeys(ios, new Set(['image']), `${WHERE} "icon"."ios"`)
    if (ios.image !== undefined) {
      icon.ios = assetPng(ios.image, `${WHERE} "icon"."ios"."image"`)
      icon.iosSet = true
    }
  }
  if (raw.android !== undefined) {
    const android = plainObject(raw.android, `${WHERE} "icon"."android"`)
    unknownKeys(
      android,
      new Set(['image', 'foregroundImage', 'backgroundImage', 'monochromeImage']),
      `${WHERE} "icon"."android"`,
    )
    if (android.image !== undefined) {
      icon.android = assetPng(android.image, `${WHERE} "icon"."android"."image"`)
      icon.androidSet = true
    }
    const foreground = android.foregroundImage !== undefined
    const background = android.backgroundImage !== undefined
    if (foreground !== background) {
      throw new CliError(`${WHERE} "icon"."android" needs both "foregroundImage" and "backgroundImage".`)
    }
    if (android.monochromeImage !== undefined && !foreground) {
      throw new CliError(`${WHERE} "icon"."android"."monochromeImage" needs "foregroundImage" and "backgroundImage".`)
    }
    if (foreground) {
      icon.foreground = assetPng(android.foregroundImage, `${WHERE} "icon"."android"."foregroundImage"`)
      icon.foregroundSet = true
      icon.background = assetPng(android.backgroundImage, `${WHERE} "icon"."android"."backgroundImage"`)
      icon.backgroundSet = true
    }
    if (android.monochromeImage !== undefined) {
      icon.monochrome = assetPng(android.monochromeImage, `${WHERE} "icon"."android"."monochromeImage"`)
      icon.monochromeSet = true
    }
  }
  if (raw.web !== undefined) {
    const web = plainObject(raw.web, `${WHERE} "icon"."web"`)
    unknownKeys(web, new Set(['favicon']), `${WHERE} "icon"."web"`)
    if (web.favicon !== undefined) icon.favicon = assetPng(web.favicon, `${WHERE} "icon"."web"."favicon"`)
  }
  if (!icon.iosSet) icon.ios = icon.image
  if (!icon.androidSet) icon.android = icon.image
  return icon
}

/** @param {unknown} value @param {string} where */
function assetPng(value, where) {
  if (typeof value !== 'string' || value.startsWith('/') || value.split('/').includes('..') || !ASSET_PNG.test(value)) {
    throw new CliError(`${where} must be a PNG path under assets/, like "icon.png" or "android/foreground.png".`)
  }
  return value
}

/** @param {unknown} value @param {string} where @param {string} filename */
function projectFile(value, where, filename) {
  if (typeof value !== 'string' || value.startsWith('/') || value.split(/[\\/]/).includes('..') || path.basename(value) !== filename) {
    throw new CliError(`${where} must be a relative path to ${filename}.`)
  }
  return value
}

/**
 * @param {unknown} value
 * @param {{ id: string, build: number }} shared
 */
function iosOf(value, shared) {
  const ios = {
    bundleIdentifier: shared.id,
    buildNumber: shared.build,
    deploymentTarget: '17.0',
    infoPlist: /** @type {Record<string, unknown>} */ ({}),
    entitlements: /** @type {Record<string, unknown>} */ ({}),
    googleServicesFile: /** @type {string | null} */ (null),
  }
  if (value === undefined) return ios
  const raw = plainObject(value, `${WHERE} "ios"`)
  unknownKeys(
    raw,
    new Set(['bundleIdentifier', 'buildNumber', 'deploymentTarget', 'infoPlist', 'entitlements', 'googleServicesFile']),
    `${WHERE} "ios"`,
  )
  if (raw.bundleIdentifier !== undefined) {
    ios.bundleIdentifier = bundleId(raw.bundleIdentifier, `${WHERE} "ios"."bundleIdentifier"`, 'the iOS bundle ID')
  }
  if (raw.buildNumber !== undefined) ios.buildNumber = wholeNumber(raw.buildNumber, `${WHERE} "ios"."buildNumber"`, 1)
  if (raw.deploymentTarget !== undefined) {
    if (typeof raw.deploymentTarget !== 'string' || !/^\d+\.\d+(\.\d+)?$/.test(raw.deploymentTarget)) {
      throw new CliError(`${WHERE} "ios"."deploymentTarget" must look like "17.0".`)
    }
    ios.deploymentTarget = raw.deploymentTarget
  }
  if (raw.infoPlist !== undefined) ios.infoPlist = plistObject(raw.infoPlist, `${WHERE} "ios"."infoPlist"`)
  if (raw.entitlements !== undefined) ios.entitlements = plistObject(raw.entitlements, `${WHERE} "ios"."entitlements"`)
  if (raw.googleServicesFile !== undefined) {
    ios.googleServicesFile = projectFile(raw.googleServicesFile, `${WHERE} "ios"."googleServicesFile"`, 'GoogleService-Info.plist')
  }
  return ios
}

/**
 * @param {unknown} value
 * @param {{ id: string, build: number }} shared
 */
function androidOf(value, shared) {
  const android = {
    package: shared.id,
    versionCode: shared.build,
    minSdkVersion: 24,
    targetSdkVersion: 37,
    permissions: /** @type {string[]} */ ([]),
    blockedPermissions: /** @type {string[]} */ ([]),
    allowBackup: true,
    softwareKeyboardLayoutMode: /** @type {KeyboardMode} */ ('resize'),
    intentFilters: /** @type {IntentFilter[]} */ ([]),
    googleServicesFile: /** @type {string | null} */ (null),
  }
  if (value === undefined) return android
  const raw = plainObject(value, `${WHERE} "android"`)
  unknownKeys(
    raw,
    new Set([
      'package', 'versionCode', 'minSdkVersion', 'targetSdkVersion', 'permissions', 'blockedPermissions',
      'allowBackup', 'softwareKeyboardLayoutMode', 'intentFilters', 'googleServicesFile',
    ]),
    `${WHERE} "android"`,
  )
  if (raw.package !== undefined) android.package = bundleId(raw.package, `${WHERE} "android"."package"`, 'the Android application ID')
  if (raw.versionCode !== undefined) android.versionCode = wholeNumber(raw.versionCode, `${WHERE} "android"."versionCode"`, 1)
  if (raw.minSdkVersion !== undefined) android.minSdkVersion = wholeNumber(raw.minSdkVersion, `${WHERE} "android"."minSdkVersion"`, 24)
  if (raw.targetSdkVersion !== undefined) {
    android.targetSdkVersion = wholeNumber(raw.targetSdkVersion, `${WHERE} "android"."targetSdkVersion"`, 1)
  }
  if (android.targetSdkVersion < android.minSdkVersion) {
    throw new CliError(`${WHERE} "android"."targetSdkVersion" must be ${android.minSdkVersion} or more.`)
  }
  if (raw.permissions !== undefined) android.permissions = permissionList(raw.permissions, `${WHERE} "android"."permissions"`)
  if (raw.blockedPermissions !== undefined) {
    android.blockedPermissions = permissionList(raw.blockedPermissions, `${WHERE} "android"."blockedPermissions"`)
  }
  const overlap = android.permissions.find((name) => android.blockedPermissions.includes(name))
  if (overlap) throw new CliError(`${WHERE} "android" lists "${overlap}" in both "permissions" and "blockedPermissions".`)
  if (raw.allowBackup !== undefined) {
    if (typeof raw.allowBackup !== 'boolean') throw new CliError(`${WHERE} "android"."allowBackup" must be true or false.`)
    android.allowBackup = raw.allowBackup
  }
  if (raw.softwareKeyboardLayoutMode !== undefined) {
    android.softwareKeyboardLayoutMode = oneOf(
      raw.softwareKeyboardLayoutMode,
      ['resize', 'pan'],
      `${WHERE} "android"."softwareKeyboardLayoutMode"`,
      'resize',
    )
  }
  if (raw.intentFilters !== undefined) android.intentFilters = intentFilters(raw.intentFilters)
  if (raw.googleServicesFile !== undefined) {
    android.googleServicesFile = projectFile(raw.googleServicesFile, `${WHERE} "android"."googleServicesFile"`, 'google-services.json')
  }
  return android
}

/** @param {unknown} value @param {string} where @returns {string[]} */
function permissionList(value, where) {
  if (!Array.isArray(value) || !value.length) throw new CliError(`${where} must be a list of Android permissions.`)
  return value.map((item, index) => {
    if (typeof item !== 'string' || !REVERSE_DNS.test(item)) {
      throw new CliError(`${where}[${index}] must be an Android permission like "android.permission.CAMERA".`)
    }
    return item
  })
}

/** @param {unknown} value @returns {IntentFilter[]} */
function intentFilters(value) {
  const where = `${WHERE} "android"."intentFilters"`
  if (!Array.isArray(value) || !value.length) throw new CliError(`${where} must be a list of intent filters.`)
  return value.map((item, index) => {
    const at = `${where}[${index}]`
    const filter = plainObject(item, at)
    unknownKeys(filter, new Set(['action', 'data', 'category', 'autoVerify']), at)
    if (typeof filter.action !== 'string' || !REVERSE_DNS.test(filter.action)) {
      throw new CliError(`${at} "action" must be an Android action like "android.intent.action.VIEW".`)
    }
    /** @type {IntentData[]} */
    const data = []
    if (filter.data !== undefined) {
      if (!Array.isArray(filter.data) || !filter.data.length) throw new CliError(`${at} "data" must be a list of data entries.`)
      for (const [dataIndex, entry] of filter.data.entries()) {
        data.push(intentData(entry, `${at} "data"[${dataIndex}]`))
      }
    }
    /** @type {string[]} */
    let categories = ['android.intent.category.DEFAULT']
    if (filter.category !== undefined) {
      if (!Array.isArray(filter.category) || !filter.category.length) throw new CliError(`${at} "category" must be a list of categories.`)
      categories = filter.category.map((category, categoryIndex) => {
        if (typeof category !== 'string' || !REVERSE_DNS.test(category)) {
          throw new CliError(`${at} "category"[${categoryIndex}] must be an Android category.`)
        }
        return category
      })
    }
    if (filter.autoVerify !== undefined && typeof filter.autoVerify !== 'boolean') {
      throw new CliError(`${at} "autoVerify" must be true or false.`)
    }
    return { action: filter.action, categories, data, autoVerify: filter.autoVerify === true }
  })
}

/** @param {unknown} value @param {string} where @returns {IntentData} */
function intentData(value, where) {
  const data = plainObject(value, where)
  unknownKeys(data, new Set(['scheme', 'host', 'pathPrefix', 'mimeType']), where)
  /** @type {IntentData} */
  const entry = {}
  if (data.scheme !== undefined) {
    if (typeof data.scheme !== 'string' || !SCHEME.test(data.scheme)) throw new CliError(`${where} "scheme" must be a URL scheme.`)
    entry.scheme = data.scheme
  }
  if (data.host !== undefined) {
    if (typeof data.host !== 'string' || !/^[A-Za-z0-9.-]+$/.test(data.host)) {
      throw new CliError(`${where} "host" must be a hostname.`)
    }
    entry.host = data.host
  }
  if (data.pathPrefix !== undefined) {
    if (typeof data.pathPrefix !== 'string' || !data.pathPrefix.startsWith('/')) {
      throw new CliError(`${where} "pathPrefix" must start with "/".`)
    }
    entry.pathPrefix = data.pathPrefix
  }
  if (data.mimeType !== undefined) {
    if (typeof data.mimeType !== 'string' || !/^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+*-]+$/.test(data.mimeType)) {
      throw new CliError(`${where} "mimeType" must look like "image/png".`)
    }
    entry.mimeType = data.mimeType
  }
  if (!entry.scheme && !entry.host && !entry.pathPrefix && !entry.mimeType) {
    throw new CliError(`${where} needs a scheme, host, pathPrefix, or mimeType.`)
  }
  return entry
}

/**
 * @param {unknown} value
 * @param {{ name: string, description: string | null, defaultLocale: string }} shared
 */
function webOf(value, shared) {
  const web = {
    name: shared.name,
    lang: shared.defaultLocale,
    shortName: shared.name,
    description: shared.description,
    display: /** @type {AppIdentity['web']['display']} */ (null),
    startUrl: /** @type {string | null} */ (null),
    scope: /** @type {string | null} */ (null),
    dir: /** @type {AppIdentity['web']['dir']} */ (null),
    manifest: false,
  }
  if (value === undefined) return web
  const raw = plainObject(value, `${WHERE} "web"`)
  unknownKeys(
    raw,
    new Set(['name', 'lang', 'shortName', 'description', 'display', 'startUrl', 'scope', 'dir']),
    `${WHERE} "web"`,
  )
  if (raw.name !== undefined) web.name = displayName(raw.name, `${WHERE} "web"."name"`)
  if (raw.lang !== undefined) {
    localeCode(raw.lang, `${WHERE} "web"."lang"`)
    web.lang = /** @type {string} */ (raw.lang)
  }
  if (raw.shortName !== undefined) web.shortName = displayName(raw.shortName, `${WHERE} "web"."shortName"`)
  else web.shortName = web.name
  if (raw.description !== undefined) web.description = prose(raw.description, `${WHERE} "web"."description"`)
  if (raw.display !== undefined) {
    web.display = oneOf(raw.display, ['standalone', 'fullscreen', 'minimal-ui', 'browser'], `${WHERE} "web"."display"`, null)
  }
  if (raw.startUrl !== undefined) web.startUrl = webPath(raw.startUrl, `${WHERE} "web"."startUrl"`)
  if (raw.scope !== undefined) web.scope = webPath(raw.scope, `${WHERE} "web"."scope"`)
  if (raw.dir !== undefined) web.dir = oneOf(raw.dir, ['auto', 'ltr', 'rtl'], `${WHERE} "web"."dir"`, null)
  web.manifest = ['shortName', 'description', 'display', 'startUrl', 'scope', 'dir'].some((key) => raw[key] !== undefined)
  return web
}

/** @param {unknown} value @param {string} where */
function webPath(value, where) {
  if (typeof value !== 'string' || !WEB_PATH.test(value) || value.split('/').includes('..')) {
    throw new CliError(`${where} must be a path starting with "/", like "/".`)
  }
  return value
}

/** @param {unknown} value @param {string} where @returns {Record<string, unknown>} */
function plistObject(value, where) {
  const object = plainObject(value, where)
  for (const [key, item] of Object.entries(object)) {
    if (!PLIST_KEY.test(key)) throw new CliError(`${where} key "${key}" must be letters, digits, ".", "_" or "-".`)
    plistValue(item, `${where} "${key}"`)
  }
  return object
}

/** @param {unknown} value @param {string} where */
function plistValue(value, where) {
  if (typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new CliError(`${where} must be a finite number.`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => plistValue(item, `${where}[${index}]`))
    return
  }
  if (value && typeof value === 'object') {
    plistObject(value, where)
    return
  }
  throw new CliError(`${where} must be a string, number, boolean, array, or object.`)
}

const ORIENTATIONS = {
  default: {
    iphone: 'UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
    ipad: 'UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
  },
  portrait: {
    iphone: 'UIInterfaceOrientationPortrait',
    ipad: 'UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown',
  },
  landscape: {
    iphone: 'UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
    ipad: 'UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight',
  },
}

const KEYBOARD = { resize: 'adjustResize', pan: 'adjustPan' }
const SCREEN = { default: 'unspecified', portrait: 'portrait', landscape: 'landscape' }

/** The app target includes this. Test targets include Identity.xcconfig only, so plist and entitlement settings stay off them. */
const IOS_APP_INFO = 'apps/ios/Config/AppInfo.xcconfig'
const WEB_MANIFEST = 'apps/web/public/manifest.webmanifest'

/** @param {'debug' | 'release'} variant */
const androidManifest = (variant) => `apps/android/app/src/${variant}/AndroidManifest.xml`

/**
 * Firestore collection for this app's install rows: `<app id>_data`.
 * "com.acme.notes" becomes `com_acme_notes_data`. The display name is not used, so two names that slug the same way stay apart.
 * @param {string} id
 */
export function installsCollection(id) {
  const slug = id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  return `${slug}_data`
}

/**
 * @param {AppIdentity} app
 * @param {string} root
 * @param {string[]} [nativeModules]
 * @returns {Output[]}
 */
export function appOutputs(app, root, nativeModules = [], packages = []) {
  const source = 'contracts/app.json'
  const orientations = ORIENTATIONS[app.orientation]
  /** @type {Output[]} */
  const outputs = [
    {
      path: OUT.iosIdentity,
      content: `// ${banner(source)}
APP_DISPLAY_NAME = ${app.name}
APP_BUNDLE_ID = ${app.ios.bundleIdentifier}
APP_VERSION = ${app.version}
APP_BUILD = ${app.ios.buildNumber}
APP_DEPLOYMENT_TARGET = ${app.ios.deploymentTarget}
APP_ORIENTATIONS_IPHONE = ${orientations.iphone}
APP_ORIENTATIONS_IPAD = ${orientations.ipad}
`,
    },
    {
      path: `${OUT.iosGenerated}/AppIdentity.swift`,
      content: swiftIdentity(app, source),
    },
    {
      path: OUT.androidIdentity,
      content: androidProperties(app, source),
    },
    {
      path: `${OUT.androidKotlin}/AppIdentity.kt`,
      content: kotlinIdentity(app, source),
    },
    {
      path: `${OUT.webGenerated}/app.ts`,
      content: typescriptIdentity(app, source),
    },
    {
      path: IOS_APP_INFO,
      content: iosAppInfo(app, source),
    },
  ]
  const plist = iosPlist(app)
  if (plist) outputs.push({ path: `${OUT.iosGenerated}/GeneratedInfo.plist`, content: plistXml(plist, source) })
  if (Object.keys(app.ios.entitlements).length) {
    outputs.push({ path: `${OUT.iosGenerated}/App.entitlements`, content: plistXml(app.ios.entitlements, source) })
  }
  const manifest = androidManifestXml(app, source)
  if (manifest) {
    outputs.push({ path: androidManifest('debug'), content: manifest })
    outputs.push({ path: androidManifest('release'), content: manifest })
  }
  if (app.web.manifest) outputs.push({ path: WEB_MANIFEST, content: webManifest(app, source) })
  outputs.push(...splashOutputs(app, root, source))
  const enabled = (app.sdks ?? []).map((id) => packages.find((pkg) => pkg.id === id)).filter((pkg) => pkg != null)
  outputs.push(...sdkRegistryOutputs(app.sdks ?? [], nativeModules, enabled, source))
  return outputs
}

/** Files outside the generated directories that this contract may leave behind. @type {string[]} */
export const APP_OPTIONAL_FILES = [WEB_MANIFEST, androidManifest('debug'), androidManifest('release')]

/** @param {AppIdentity} app @param {string} source */
function swiftIdentity(app, source) {
  const description = app.description === null ? 'nil' : swiftString(app.description)
  const schemes = app.schemes.map(swiftString).join(', ')
  const installs = installsCollection(app.id)
  return `// ${banner(source)}

/// The app's name, identifier and version, shared with the Android and web apps.
nonisolated enum AppIdentity {
    static let name = ${swiftString(app.name)}
    static let id = ${swiftString(app.ios.bundleIdentifier)}
    static let version = ${swiftString(app.version)}
    static let build = ${app.ios.buildNumber}
    /// Firestore collection of FCM installs, the app id plus "_data".
    static let installsCollection = ${swiftString(installs)}
    static let description: String? = ${description}
    static let schemes: [String] = [${schemes}]
    static let orientation = ${swiftString(app.orientation)}
    static let userInterfaceStyle = ${swiftString(app.userInterfaceStyle)}
    static let splashResizeMode = ${swiftString(app.splash.resizeMode)}
}
`
}

/** @param {AppIdentity} app @param {string} source */
function androidProperties(app, source) {
  const google = app.android.googleServicesFile ? `googleServicesFile=${app.android.googleServicesFile}\n` : ''
  return `# ${banner(source)}
applicationId=${app.android.package}
versionName=${app.version}
versionCode=${app.android.versionCode}
minSdkVersion=${app.android.minSdkVersion}
targetSdkVersion=${app.android.targetSdkVersion}
allowBackup=${app.android.allowBackup}
windowSoftInputMode=${KEYBOARD[app.android.softwareKeyboardLayoutMode]}
screenOrientation=${SCREEN[app.orientation]}
${google}`
}

/** @param {AppIdentity} app @param {string} source */
function kotlinIdentity(app, source) {
  const description = app.description === null ? 'null' : kotlinString(app.description)
  const schemes = app.schemes.length ? `listOf(${app.schemes.map(kotlinString).join(', ')})` : 'emptyList()'
  const installs = installsCollection(app.id)
  return `// ${banner(source)}
package app.generated

/** The app's name, identifier and version, shared with the iOS and web apps. */
object AppIdentity {
    const val NAME = ${kotlinString(app.name)}
    const val ID = ${kotlinString(app.android.package)}
    const val VERSION = ${kotlinString(app.version)}
    const val BUILD = ${app.android.versionCode}
    /** Firestore collection of FCM installs, the app id plus "_data". */
    const val INSTALLS_COLLECTION = ${kotlinString(installs)}
    val DESCRIPTION: String? = ${description}
    val SCHEMES: List<String> = ${schemes}
    const val ORIENTATION = ${kotlinString(app.orientation)}
    const val USER_INTERFACE_STYLE = ${kotlinString(app.userInterfaceStyle)}
    const val SPLASH_RESIZE_MODE = ${kotlinString(app.splash.resizeMode)}
}
`
}

/** @param {AppIdentity} app @param {string} source */
function typescriptIdentity(app, source) {
  const installs = installsCollection(app.id)
  return `// ${banner(source)}

/** The app's name, identifier and version, shared with the iOS and Android apps. */
export const AppIdentity = {
  name: ${JSON.stringify(app.web.name)},
  id: ${JSON.stringify(app.id)},
  version: ${JSON.stringify(app.version)},
  build: ${app.build},
  installsCollection: ${JSON.stringify(installs)},
  lang: ${JSON.stringify(app.web.lang)},
  description: ${JSON.stringify(app.web.description)},
  schemes: ${JSON.stringify(app.schemes)},
  orientation: ${JSON.stringify(app.orientation)},
  userInterfaceStyle: ${JSON.stringify(app.userInterfaceStyle)},
  splashResizeMode: ${JSON.stringify(app.splash.resizeMode)},
  web: {
    shortName: ${JSON.stringify(app.web.shortName)},
    manifest: ${app.web.manifest},
  },
} as const
`
}

/** @param {AppIdentity} app @param {string} source */
function iosAppInfo(app, source) {
  const lines = [`// ${banner(source)}`]
  if (iosPlist(app)) lines.push('INFOPLIST_FILE = App/Generated/GeneratedInfo.plist')
  if (Object.keys(app.ios.entitlements).length) lines.push('CODE_SIGN_ENTITLEMENTS = App/Generated/App.entitlements')
  if (app.splash.image) lines.push('INFOPLIST_KEY_UILaunchScreen_ImageName = LaunchImage')
  if (app.ios.googleServicesFile) lines.push(`GOOGLE_SERVICE_INFO_PLIST = ${app.ios.googleServicesFile}`)
  return `${lines.join('\n')}\n`
}

/** Merged with the generated Info.plist. Null when the contract adds nothing. @param {AppIdentity} app */
function iosPlist(app) {
  /** @type {Record<string, unknown>} */
  const plist = { ...app.ios.infoPlist }
  if (app.schemes.length) plist.CFBundleURLTypes = [{ CFBundleURLSchemes: app.schemes }]
  if (app.userInterfaceStyle !== 'automatic') {
    plist.UIUserInterfaceStyle = app.userInterfaceStyle === 'light' ? 'Light' : 'Dark'
  }
  return Object.keys(plist).length ? plist : null
}

/** @param {AppIdentity} app @param {string} source */
function androidManifestXml(app, source) {
  const permissions = [
    ...app.android.permissions.map((name) => `    <uses-permission android:name="${xml(name)}" />`),
    ...app.android.blockedPermissions.map((name) => `    <uses-permission android:name="${xml(name)}" tools:node="remove" />`),
  ]
  const filters = androidFilters(app).map(intentFilterXml)
  if (!permissions.length && !filters.length) return null
  const application = filters.length
    ? `
    <application>
        <activity android:name=".MainActivity">
${filters.join('\n')}
        </activity>
    </application>`
    : ''
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- ${banner(source)} -->
<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
${permissions.join('\n')}${application}
</manifest>
`
}

/** Scheme links, then any filters from the contract. A scheme already listed there is not repeated. @param {AppIdentity} app @returns {IntentFilter[]} */
function androidFilters(app) {
  /** @type {IntentFilter[]} */
  const fromSchemes = []
  for (const scheme of app.schemes) {
    const covered = app.android.intentFilters.some(
      (filter) => filter.action === 'android.intent.action.VIEW' && filter.data.some((item) => item.scheme === scheme),
    )
    if (covered) continue
    fromSchemes.push({
      action: 'android.intent.action.VIEW',
      categories: ['android.intent.category.DEFAULT', 'android.intent.category.BROWSABLE'],
      data: [{ scheme }],
      autoVerify: false,
    })
  }
  return [...fromSchemes, ...app.android.intentFilters]
}

/** @param {IntentFilter} filter */
function intentFilterXml(filter) {
  const verify = filter.autoVerify ? ' android:autoVerify="true"' : ''
  const categories = filter.categories.map((name) => `                <category android:name="${xml(name)}" />`).join('\n')
  const data = filter.data
    .map((item) => {
      const attrs = [
        item.scheme ? `android:scheme="${xml(item.scheme)}"` : '',
        item.host ? `android:host="${xml(item.host)}"` : '',
        item.pathPrefix ? `android:pathPrefix="${xml(item.pathPrefix)}"` : '',
        item.mimeType ? `android:mimeType="${xml(item.mimeType)}"` : '',
      ].filter(Boolean)
      return `                <data ${attrs.join(' ')} />`
    })
    .join('\n')
  return `            <intent-filter${verify}>
                <action android:name="${xml(filter.action)}" />
${categories}${data ? `\n${data}` : ''}
            </intent-filter>`
}

/** @param {AppIdentity} app @param {string} source */
function webManifest(app, source) {
  /** @type {Record<string, unknown>} */
  const manifest = {
    name: app.web.name,
    short_name: app.web.shortName,
    lang: app.web.lang,
    icons: [{ src: '/favicon.ico', sizes: '48x48', type: 'image/x-icon' }],
  }
  if (app.web.description) manifest.description = app.web.description
  if (app.web.display) manifest.display = app.web.display
  if (app.web.startUrl) manifest.start_url = app.web.startUrl
  if (app.web.scope) manifest.scope = app.web.scope
  if (app.web.dir) manifest.dir = app.web.dir
  return `${JSON.stringify({ $generated: banner(source), ...manifest }, null, 2)}\n`
}

/**
 * @param {AppIdentity} app
 * @param {string} root
 * @param {string} source
 * @returns {Output[]}
 */
function splashOutputs(app, root, source) {
  if (!app.splash.image) return []
  const relative = `assets/${app.splash.image}`
  const file = path.join(root, relative)
  if (!existsSync(file)) throw new CliError(`${relative} is missing (splash.image).`)
  const png = readFileSync(file)
  const set = `${OUT.iosGenerated}/LaunchImage.xcassets/LaunchImage.imageset`
  return [
    {
      path: `${OUT.iosGenerated}/LaunchImage.xcassets/Contents.json`,
      content: `${xcodeJson({ info: { author: 'xcode', version: 1 } })}\n`,
    },
    {
      path: `${set}/Contents.json`,
      content: `${xcodeJson({
        images: [{ filename: 'splash.png', idiom: 'universal' }],
        info: { author: 'xcode', version: 1 },
      })}\n`,
    },
    { path: `${set}/splash.png`, content: png },
    { path: `${OUT.androidRes}/drawable/generated_splash.png`, content: png },
    {
      path: `${OUT.androidRes}/values/generated_splash.xml`,
      content: `<?xml version="1.0" encoding="utf-8"?>
<!-- ${banner(source)} -->
<resources>
    <style name="Theme.App">
        <item name="android:windowSplashScreenAnimatedIcon">@drawable/generated_splash</item>
    </style>
</resources>
`,
    },
  ]
}

/** @param {string[]} sdks @param {string[]} nativeModules @param {import('./packages.js').CapabilityPackage[]} packages @param {string} source @returns {Output[]} */
function sdkRegistryOutputs(sdks, nativeModules, packages, source) {
  const parsedNative = nativeModules.map((name) => normalizeNativeModuleName(name))
  const hasNative = parsedNative.length > 0

  /** @type {string[]} */
  const swiftRegistrations = []
  if (hasNative) {
    const cases = parsedNative
      .map(
        ({ snake, pascal }) =>
          `            case ${swiftString(snake)}:\n                return await ${pascal}NativeModule.invoke(payloadJson: payloadJson)`,
      )
      .join('\n')
    swiftRegistrations.push(
      `        register("native") { method, payloadJson in\n            switch method {\n${cases}\n            default:\n                let escaped = method.replacingOccurrences(of: "\\\\", with: "\\\\\\\\").replacingOccurrences(of: "\\"", with: "\\\\\\"")\n                return "{\\"ok\\":false,\\"code\\":\\"method_not_found\\",\\"message\\":\\"Unknown native module method '\\(escaped)'\\"}"\n            }\n        }`,
    )
  }
  for (const pkg of packages) {
    swiftRegistrations.push(
      `        register(${swiftString(pkg.id)}) { method, payloadJson in\n            await ${pkg.ios.type}.invoke(method: method, payloadJson: payloadJson)\n        }`,
    )
  }
  const swiftImport = packages.length ? 'import GeeknativePackages\n\n' : ''
  const swiftBody = swiftRegistrations.length ? swiftRegistrations.join('\n') : '        _ = register'

  const kotlinImports = [
    'import android.content.Context',
    'import androidx.activity.ComponentActivity',
    ...parsedNative.map(({ pascal }) => `import app.nativemodules.${pascal}NativeModule`),
    ...packages.map((pkg) => `import ${pkg.android.type}`),
  ].join('\n')
  const kotlinAttach = `    @Suppress("UNUSED_PARAMETER")\n    fun attach(activity: ComponentActivity) = Unit`
  /** @type {string[]} */
  const kotlinRegistrations = []
  if (hasNative) {
    const branches = parsedNative
      .map(
        ({ snake, pascal }) =>
          `                ${kotlinString(snake)} -> ${pascal}NativeModule.invoke(context, payloadJson)`,
      )
      .join('\n')
    kotlinRegistrations.push(
      `        register("native") { method, payloadJson ->\n            when (method) {\n${branches}\n                else -> "{\\"ok\\":false,\\"code\\":\\"method_not_found\\",\\"message\\":\\"Unknown native module method '\${method.replace("\\\\", "\\\\\\\\").replace("\\"", "\\\\\\"")}'\\"}"\n            }\n        }`,
    )
  }
  for (const pkg of packages) {
    const typeName = pkg.android.type.split('.').pop()
    kotlinRegistrations.push(
      `        register(${kotlinString(pkg.id)}) { method, payloadJson ->\n            ${typeName}.invoke(context, method, payloadJson)\n        }`,
    )
  }
  const kotlinRegister = kotlinRegistrations.length
    ? `    fun registerLivePlugins(\n        context: Context,\n        register: (String, suspend (String, String) -> String) -> Unit,\n    ) {\n${kotlinRegistrations.join('\n')}\n    }`
    : `    @Suppress("UNUSED_PARAMETER")\n    fun registerLivePlugins(\n        context: Context,\n        register: (String, suspend (String, String) -> String) -> Unit,\n    ) = Unit`

  const tsImportLines = [
    ...parsedNative.map(({ camel }) => `import { ${camel}NativeModule } from '../native/${camel}NativeModule'`),
    ...packages.map((pkg) => `import { ${hostExportName(pkg.id)} } from ${JSON.stringify(pkg.npm.name)}`),
  ]
  const tsImports = tsImportLines.length ? `${tsImportLines.join('\n')}\n\n` : ''
  /** @type {string[]} */
  const tsRegistrations = []
  if (hasNative) {
    const cases = parsedNative
      .map(
        ({ snake, camel }) =>
          `      case ${JSON.stringify(snake)}:\n        return ${camel}NativeModule(payloadJson)`,
      )
      .join('\n')
    tsRegistrations.push(
      `  register('native', async (method, payloadJson) => {\n    switch (method) {\n${cases}\n      default:\n        return JSON.stringify({\n          ok: false,\n          code: 'method_not_found',\n          message: \`Unknown native module method '\${method}'\`,\n        })\n    }\n  })`,
    )
  }
  for (const pkg of packages) {
    const exportName = hostExportName(pkg.id)
    tsRegistrations.push(
      `  register(${JSON.stringify(pkg.id)}, (method, payloadJson) => ${exportName}(method, payloadJson))`,
    )
  }
  const tsRegister = tsRegistrations.length
    ? `export function registerLiveSdkPlugins(\n  register: (sdk: string, plugin: (method: string, payloadJson: string) => Promise<string> | string) => void,\n): void {\n${tsRegistrations.join('\n')}\n}`
    : `export function registerLiveSdkPlugins(\n  _register: (sdk: string, plugin: (method: string, payloadJson: string) => Promise<string> | string) => void,\n): void {}`

  const swiftEnabled = sdks.map(swiftString).join(', ')
  const kotlinEnabled = sdks.length ? `listOf(${sdks.map(kotlinString).join(', ')})` : 'emptyList()'
  const tsEnabled = sdks.map((id) => JSON.stringify(id)).join(', ')

  return [
    {
      path: `${OUT.iosGenerated}/AppSdks.swift`,
      content: `// ${banner(source)}

${swiftImport}/// Capability SDKs enabled for this application in contracts/app.json.
nonisolated enum AppSdks {
    static let enabled: [String] = [${swiftEnabled}]

    static func registerLivePlugins(
        _ register: (String, @escaping @Sendable (String, String) async -> String) -> Void
    ) {
${swiftBody}
    }
}
`,
    },
    {
      path: `${OUT.androidKotlin}/AppSdks.kt`,
      content: `// ${banner(source)}
package app.generated

${kotlinImports}

/** Capability SDKs enabled for this application in contracts/app.json. */
object AppSdks {
    val ENABLED: List<String> = ${kotlinEnabled}

${kotlinAttach}

${kotlinRegister}
}
`,
    },
    {
      path: `${OUT.webGenerated}/sdks.ts`,
      content: `// ${banner(source)}
${tsImports}/** Capability SDKs enabled for this application in contracts/app.json. */
export const AppSdks = {
  enabled: [${tsEnabled}] as const,
} as const

${tsRegister}
`,
    },
  ]
}

/** @param {Record<string, unknown>} value @param {string} source */
function plistXml(value, source) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${banner(source)} -->
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
${plistNode(value, '')}
</plist>
`
}

/** @param {unknown} value @param {string} indent */
function plistNode(value, indent) {
  const pad = `${indent}    `
  if (typeof value === 'string') return `${indent}<string>${xml(value)}</string>`
  if (typeof value === 'boolean') return `${indent}<${value}/>`
  if (typeof value === 'number') {
    const tag = Number.isInteger(value) ? 'integer' : 'real'
    return `${indent}<${tag}>${value}</${tag}>`
  }
  if (Array.isArray(value)) {
    if (!value.length) return `${indent}<array/>`
    return `${indent}<array>\n${value.map((item) => plistNode(item, pad)).join('\n')}\n${indent}</array>`
  }
  const entries = Object.entries(/** @type {Record<string, unknown>} */ (value)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  if (!entries.length) return `${indent}<dict/>`
  const body = entries.map(([key, item]) => `${pad}<key>${xml(key)}</key>\n${plistNode(item, pad)}`).join('\n')
  return `${indent}<dict>\n${body}\n${indent}</dict>`
}

/** @param {string} value */
function xml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
