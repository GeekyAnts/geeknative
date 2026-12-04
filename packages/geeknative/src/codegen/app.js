// @ts-check
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { readJson } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'
import { sdkDirs } from '../lib/project.js'
import { banner, kotlinString, OUT, swiftString } from './util.js'

/**
 * @typedef {'strict' | 'adapted'} ConsistencyLevel
 * @typedef {{ name: string, id: string, version: string, build: number, defaultLocale: string, consistency: ConsistencyLevel, sdks: string[] }} AppIdentity
 * @typedef {{ path: string, content: string | Buffer }} Output
 */

export const KNOWN_SDKS = ['location']

/** @param {string} root @returns {AppIdentity} */
export function readApp(root) {
  return validateApp(readJson(path.join(root, 'contracts', 'app.json'), 'contracts/app.json'))
}

/**
 * Checks an app identity and fills in defaults. Throws a CliError describing the first problem.
 * @param {any} app
 * @returns {AppIdentity}
 */
export function validateApp(app) {
  const where = 'contracts/app.json'
  if (typeof app.name !== 'string' || !app.name.trim() || /[\n$]|\/\//.test(app.name)) {
    throw new CliError(`${where} "name" must be a non-empty display name without "$", "//" or line breaks.`)
  }
  if (typeof app.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(app.id)) {
    throw new CliError(`${where} "id" must be a reverse-DNS identifier like "com.acme.notes" (used as the iOS bundle ID and Android application ID).`)
  }
  if (typeof app.version !== 'string' || !/^\d+(\.\d+){0,2}$/.test(app.version)) {
    throw new CliError(`${where} "version" must look like "1.0.0".`)
  }
  if (!Number.isInteger(app.build) || app.build < 1) {
    throw new CliError(`${where} "build" must be a whole number of 1 or more.`)
  }
  const defaultLocale = app.defaultLocale ?? 'en'
  if (typeof defaultLocale !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(defaultLocale)) {
    throw new CliError(`${where} "defaultLocale" must be a language code like "en" or "pt-BR".`)
  }
  const consistency = app.consistency ?? 'adapted'
  if (typeof consistency !== 'string' || !['strict', 'adapted'].includes(consistency)) {
    throw new CliError(`${where} "consistency", when given, must be "strict" or "adapted".`)
  }
  const rawSdks = app.sdks ?? []
  if (!Array.isArray(rawSdks) || rawSdks.some((s) => typeof s !== 'string' || !KNOWN_SDKS.includes(s))) {
    throw new CliError(`${where} "sdks", when given, must be an array of known SDK names (${KNOWN_SDKS.map((s) => `"${s}"`).join(', ')}).`)
  }
  const seenSdks = new Set()
  for (const sdk of rawSdks) {
    if (seenSdks.has(sdk)) throw new CliError(`${where} "sdks" lists "${sdk}" more than once.`)
    seenSdks.add(sdk)
  }
  return { name: app.name.trim(), id: app.id, version: app.version, build: app.build, defaultLocale, consistency, sdks: [...rawSdks] }
}

/** @param {AppIdentity} app @returns {Output[]} */
export function appOutputs(app) {
  const source = 'contracts/app.json'
  return [
    {
      path: OUT.iosIdentity,
      content: `// ${banner(source)}
APP_DISPLAY_NAME = ${app.name}
APP_BUNDLE_ID = ${app.id}
APP_VERSION = ${app.version}
APP_BUILD = ${app.build}
`,
    },
    {
      path: `${OUT.iosGenerated}/AppIdentity.swift`,
      content: `// ${banner(source)}

/// The app's name, identifier and version, shared with the Android and web apps.
nonisolated enum AppIdentity {
    static let name = ${swiftString(app.name)}
    static let id = ${swiftString(app.id)}
    static let version = ${swiftString(app.version)}
    static let build = ${app.build}
}
`,
    },
    {
      path: OUT.androidIdentity,
      content: `# ${banner(source)}
applicationId=${app.id}
versionName=${app.version}
versionCode=${app.build}
`,
    },
    {
      path: `${OUT.androidKotlin}/AppIdentity.kt`,
      content: `// ${banner(source)}
package app.generated

/** The app's name, identifier and version, shared with the iOS and web apps. */
object AppIdentity {
    const val NAME = ${kotlinString(app.name)}
    const val ID = ${kotlinString(app.id)}
    const val VERSION = ${kotlinString(app.version)}
    const val BUILD = ${app.build}
}
`,
    },
    {
      path: `${OUT.webGenerated}/app.ts`,
      content: `// ${banner(source)}

/** The app's name, identifier and version, shared with the iOS and Android apps. */
export const AppIdentity = {
  name: ${JSON.stringify(app.name)},
  id: ${JSON.stringify(app.id)},
  version: ${JSON.stringify(app.version)},
  build: ${app.build},
} as const
`,
    },
    ...sdkRegistryOutputs(app.sdks, source),
    ...app.sdks.flatMap((sdk) => sdkPluginOutputs(sdk, source)),
  ]
}

/** @param {string[]} sdks @param {string} source @returns {Output[]} */
function sdkRegistryOutputs(sdks, source) {
  const hasLocation = sdks.includes('location')

  const swiftFlags = sdks.map((id) => `\n    static let ${id} = true`).join('')
  const swiftBody = hasLocation
    ? '        register(GeekNativeLocation.sdkId, GeekNativeLocation.plugin())'
    : '        _ = register'

  const kotlinImports = [
    'import android.content.Context',
    'import androidx.activity.ComponentActivity',
    ...(hasLocation ? ['import app.generated.sdks.location.GeekNativeLocation'] : []),
  ].join('\n')
  const kotlinFlags = sdks.map((id) => `\n    const val ${id.toUpperCase()} = true`).join('')
  const kotlinAttach = hasLocation
    ? `    fun attach(activity: ComponentActivity) {\n        GeekNativeLocation.attach(activity)\n    }`
    : `    @Suppress("UNUSED_PARAMETER")\n    fun attach(activity: ComponentActivity) = Unit`
  const kotlinRegister = hasLocation
    ? `    fun registerLivePlugins(\n        context: Context,\n        register: (String, suspend (String, String) -> String) -> Unit,\n    ) {\n        register(GeekNativeLocation.SDK_ID, GeekNativeLocation.plugin(context))\n    }`
    : `    @Suppress("UNUSED_PARAMETER")\n    fun registerLivePlugins(\n        context: Context,\n        register: (String, suspend (String, String) -> String) -> Unit,\n    ) = Unit`

  const tsImports = hasLocation
    ? `import { createLocationPlugin, LOCATION_SDK_ID } from './sdks/location'\n\n`
    : ''
  const tsFlags = sdks.map((id) => `\n  ${id}: true,`).join('')
  const tsRegister = hasLocation
    ? `export function registerLiveSdkPlugins(\n  register: (sdk: string, plugin: (method: string, payloadJson: string) => Promise<string> | string) => void,\n): void {\n  register(LOCATION_SDK_ID, createLocationPlugin())\n}`
    : `export function registerLiveSdkPlugins(\n  _register: (sdk: string, plugin: (method: string, payloadJson: string) => Promise<string> | string) => void,\n): void {}`

  return [
    {
      path: `${OUT.iosGenerated}/AppSdks.swift`,
      content: `// ${banner(source)}

/// Capability SDKs enabled for this application in contracts/app.json.
nonisolated enum AppSdks {
    static let enabled: [String] = [${sdks.map(swiftString).join(', ')}]${swiftFlags}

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
    val ENABLED: List<String> = ${sdks.length ? `listOf(${sdks.map(kotlinString).join(', ')})` : 'emptyList()'}${kotlinFlags}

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
  enabled: [${sdks.map((s) => JSON.stringify(s)).join(', ')}] as const,${tsFlags}
} as const

${tsRegister}
`,
    },
  ]
}

/**
 * Emits the native host plugin sources for an enabled SDK into each app's generated directory.
 * Apps that omit the SDK from `contracts/app.json` receive zero files from this function.
 * @param {string} id
 * @param {string} source
 * @returns {Output[]}
 */
function sdkPluginOutputs(id, source) {
  if (id !== 'location') return []
  const dirs = sdkDirs(id)
  const head = `// ${banner(source)}\n`
  /** @type {Output[]} */
  const outputs = []

  // iOS: emit Swift plugin files (skipping standalone SwiftPM top-level aliases so user Rust types never collide).
  const iosFiles = readdirSync(dirs.ios)
    .filter((f) => f.endsWith('.swift') && f !== 'PublicAliases.swift')
    .sort()
  for (const file of iosFiles) {
    const raw = readFileSync(path.join(dirs.ios, file), 'utf8')
    outputs.push({
      path: `${OUT.iosGenerated}/Sdks/Location/${file}`,
      content: `${head}\n${raw}`,
    })
  }

  // Android: emit Kotlin plugin files under package `app.generated.sdks.location`.
  const androidFiles = readdirSync(dirs.android)
    .filter((f) => f.endsWith('.kt'))
    .sort()
  for (const file of androidFiles) {
    const raw = readFileSync(path.join(dirs.android, file), 'utf8').replace(
      /^package com\.geeknative\.location\b/m,
      'package app.generated.sdks.location',
    )
    outputs.push({
      path: `${OUT.androidKotlin}/sdks/location/${file}`,
      content: `${head}${raw}`,
    })
  }

  // Web: emit TypeScript browser plugin module.
  const webSource = readFileSync(path.join(dirs.web, 'index.ts'), 'utf8')
  outputs.push({
    path: `${OUT.webGenerated}/sdks/location.ts`,
    content: `${head}\n${webSource}`,
  })

  return outputs
}
