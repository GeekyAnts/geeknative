// @ts-check
import path from 'node:path'
import { readJson } from '../lib/fsutil.js'
import { CliError } from '../lib/log.js'
import {
  ID_PATTERN,
  normalizeConsistency as normalizeSchemaConsistency,
  normalizeLogic as normalizeSchemaLogic,
  normalizePlatforms as normalizeSchemaPlatforms,
  parseLogicFlag as parseSchemaLogicFlag,
  parsePlatformsFlag as parseSchemaPlatformsFlag,
  PLATFORM_IDS,
  validateDisplayName,
} from '../lib/create-schema.js'
import { normalizeNativeModuleName } from './native-modules.js'
import { hostExportName, readInstalledPackages } from './packages.js'
import { banner, kotlinString, OUT, swiftString } from './util.js'

export { PLATFORM_IDS }

/**
 * @typedef {import('../lib/create-schema.js').PlatformId} PlatformId
 * @typedef {import('../lib/create-schema.js').ConsistencyLevel} ConsistencyLevel
 * @typedef {import('../lib/create-schema.js').LogicMode} LogicMode
 * @typedef {{ name: string, id: string, version: string, build: number, defaultLocale: string, consistency: ConsistencyLevel, platforms: PlatformId[], logic: LogicMode, sdks: string[] }} AppIdentity
 * @typedef {{ path: string, content: string | Buffer }} Output
 */

/** @param {string} root @returns {AppIdentity} */
export function readApp(root) {
  const known = readInstalledPackages(root).map((pkg) => pkg.id)
  return validateApp(readJson(path.join(root, 'contracts', 'app.json'), 'contracts/app.json'), known)
}

/**
 * Checks an app identity and fills in defaults. Throws a CliError describing the first problem.
 * @param {any} app
 * @param {string[]} [knownSdks] package ids recorded in contracts/packages.json
 * @returns {AppIdentity}
 */
export function validateApp(app, knownSdks = []) {
  const where = 'contracts/app.json'
  if (validateDisplayName(app.name)) {
    throw new CliError(`${where} "name" must be a non-empty display name without "$", "//" or line breaks.`)
  }
  if (typeof app.id !== 'string' || !ID_PATTERN.test(app.id)) {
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
  const consistency = normalizeSchemaConsistency(app.consistency, where, CliError)
  const rawSdks = app.sdks ?? []
  if (!Array.isArray(rawSdks) || rawSdks.some((sdk) => typeof sdk !== 'string')) {
    throw new CliError(`${where} "sdks", when given, must be an array of package ids installed with \`geeknative add-package\`.`)
  }
  for (const sdk of rawSdks) {
    if (!knownSdks.includes(sdk)) {
      throw new CliError(`${where} "sdks" lists "${sdk}", which is not installed. Run \`geeknative add-package\`.`)
    }
  }
  const seenSdks = new Set()
  for (const sdk of rawSdks) {
    if (seenSdks.has(sdk)) throw new CliError(`${where} "sdks" lists "${sdk}" more than once.`)
    seenSdks.add(sdk)
  }
  const platforms = normalizePlatforms(app.platforms, where)
  const logic = normalizeLogic(app.logic, where)
  return { name: app.name.trim(), id: app.id, version: app.version, build: app.build, defaultLocale, consistency, platforms, logic, sdks: rawSdks }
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

/** @param {AppIdentity} app @param {string[]} [nativeModules] @param {import('./packages.js').CapabilityPackage[]} [packages] @returns {Output[]} */
export function appOutputs(app, nativeModules = [], packages = []) {
  const source = 'contracts/app.json'
  const enabled = app.sdks.map((id) => packages.find((pkg) => pkg.id === id)).filter((pkg) => pkg != null)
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
    ...sdkRegistryOutputs(app.sdks, nativeModules, enabled, source),
    ...app.sdks.flatMap((sdk) => sdkPluginOutputs(sdk, source)),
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
    ...parsedNative.map(
      ({ camel }) => `import { ${camel}NativeModule } from '../native/${camel}NativeModule'`,
    ),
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

  return [
    {
      path: `${OUT.iosGenerated}/AppSdks.swift`,
      content: `// ${banner(source)}

${swiftImport}/// Capability SDKs enabled for this application in contracts/app.json.
nonisolated enum AppSdks {
    static let enabled: [String] = [${sdks.map(swiftString).join(', ')}]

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
    val ENABLED: List<String> = ${sdks.length ? `listOf(${sdks.map(kotlinString).join(', ')})` : 'emptyList()'}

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
  enabled: [${sdks.map((id) => JSON.stringify(id)).join(', ')}] as const,
} as const

${tsRegister}
`,
    },
  ]
}

/**
 * Host plugins for capability packages live in the installed package. AppSdks imports them.
 * This hook stays empty so gen does not copy Swift, Kotlin, or TypeScript into the app.
 * @param {string} _id
 * @param {string} _source
 * @returns {Output[]}
 */
function sdkPluginOutputs(_id, _source) {
  return []
}
