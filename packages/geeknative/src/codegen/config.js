// @ts-check
import { existsSync } from 'node:fs'
import path from 'node:path'
import { PUBLIC_PREFIX, readProjectEnv } from '../lib/env.js'
import { CliError } from '../lib/log.js'
import { banner, kotlinString, OUT, snakeKey, swiftString } from './util.js'

const SOURCE = '.env'

/**
 * @typedef {import('../lib/env.js').ValueType} ValueType
 * @typedef {import('../lib/env.js').ClassifiedValue} ConfigValue
 * @typedef {import('../lib/env.js').ClassifiedSecret} ConfigSecret
 * @typedef {import('../lib/env.js').ClassifiedEnv} Config
 * @typedef {{ path: string, content: string | Buffer, local?: boolean }} Output `local` files come from .env, are
 * gitignored, and are written by `gen` but never compared against what's on disk.
 */

/** @param {string} root @returns {Config} */
export function readConfig(root) {
  const file = path.join(root, 'contracts', 'config.json')
  if (existsSync(file)) {
    throw new CliError(
      'contracts/config.json is no longer read. Move public values to .env as GEEKNATIVE_PUBLIC_<NAME>__<environment> and secrets as SCREAMING_SNAKE keys, then delete contracts/config.json.',
    )
  }
  return readProjectEnv(root)
}

// ---------- Generated code ----------

/** Value names sorted, so output doesn't depend on key order in .env. @param {Config} config */
const sortedValues = (config) => Object.entries(config.values).sort(([a], [b]) => (a < b ? -1 : 1))

/** Secret names sorted. @param {Config} config */
const sortedSecrets = (config) => Object.entries(config.secrets).sort(([a], [b]) => (a < b ? -1 : 1))

/**
 * @param {Config} config
 * @param {Record<string, string>} [secretValues] by secret name
 * @param {{ includeLogic?: boolean }} [options]
 * @returns {Output[]}
 */
export function configOutputs(config, secretValues = {}, { includeLogic = false } = {}) {
  /** @type {Output[]} */
  const outputs = [
    { path: `${OUT.iosGenerated}/AppConfig.swift`, content: swift(config, includeLogic) },
    { path: `${OUT.androidKotlin}/AppConfig.kt`, content: kotlin(config, includeLogic) },
    { path: `${OUT.webGenerated}/config.ts`, content: typescript(config, includeLogic) },
  ]
  const hasValues = Object.keys(config.values).length > 0
  const hasSecrets = Object.keys(config.secrets).length > 0
  if (!hasValues && !hasSecrets) return outputs
  if (hasSecrets) {
    // Mobile apps embed the values, so these two files hold real secrets and must stay out of git.
    outputs.push(
      { path: `${OUT.iosGenerated}/AppSecrets.swift`, content: swiftSecrets(config, secretValues), local: true },
      { path: `${OUT.androidKotlin}/AppSecrets.kt`, content: kotlinSecrets(config, secretValues), local: true },
      // The web side only names the keys and reads process.env on the server, so it is safe to commit.
      { path: `${OUT.webGenerated}/secrets.server.ts`, content: typescriptSecrets(config) },
    )
  }
  outputs.push({ path: ENV_EXAMPLE, content: envExample(config) })
  return outputs
}

/** The committed template for .env, listing every declared secret. */
export const ENV_EXAMPLE = '.env.example'

/** @param {Config} config */
function swiftLogicConfigExprs(config) {
  const api = config.values.apiBaseUrl
    ? config.values.apiBaseUrl.type === 'url'
      ? 'apiBaseUrl.absoluteString'
      : config.values.apiBaseUrl.type === 'string'
        ? 'apiBaseUrl'
        : 'nil'
    : 'nil'
  const ws = config.values.wsUrl
    ? config.values.wsUrl.type === 'url'
      ? 'wsUrl.absoluteString'
      : config.values.wsUrl.type === 'string'
        ? 'wsUrl'
        : 'nil'
    : 'nil'
  const rt = config.values.realtimeEnabled?.type === 'boolean' ? 'realtimeEnabled' : 'false'
  return { api, ws, rt }
}

/** @param {Config} config */
function kotlinLogicConfigExprs(config) {
  const api =
    config.values.apiBaseUrl && (config.values.apiBaseUrl.type === 'url' || config.values.apiBaseUrl.type === 'string')
      ? 'apiBaseUrl'
      : 'null'
  const ws =
    config.values.wsUrl && (config.values.wsUrl.type === 'url' || config.values.wsUrl.type === 'string')
      ? 'wsUrl'
      : 'null'
  const rt = config.values.realtimeEnabled?.type === 'boolean' ? 'realtimeEnabled' : 'false'
  return { api, ws, rt }
}

/** @param {Config} config */
function tsLogicConfigExprs(config) {
  const api =
    config.values.apiBaseUrl && (config.values.apiBaseUrl.type === 'url' || config.values.apiBaseUrl.type === 'string')
      ? 'AppConfig.apiBaseUrl'
      : 'null'
  const ws =
    config.values.wsUrl && (config.values.wsUrl.type === 'url' || config.values.wsUrl.type === 'string')
      ? 'AppConfig.wsUrl'
      : 'null'
  const rt = config.values.realtimeEnabled?.type === 'boolean' ? 'AppConfig.realtimeEnabled' : 'false'
  return { api, ws, rt }
}

/** @param {Config} config @param {boolean} includeLogic */
function swift(config, includeLogic) {
  const cases = config.environments.map((env) => `    case ${env}`).join('\n')
  const conditions = config.environments
    .map((env, i) => `        #${i === 0 ? 'if' : 'elseif'} APP_ENV_${env}\n        return .${env}`)
    .join('\n')
  const swiftTypes = { string: 'String', url: 'URL', boolean: 'Bool', int: 'Int' }
  const literal = (/** @type {ConfigValue} */ v, /** @type {string | boolean | number} */ x) =>
    v.type === 'url' ? `URL(string: ${swiftString(String(x))})!` : v.type === 'string' ? swiftString(String(x)) : String(x)
  const members = sortedValues(config).map(([name, v]) => {
    const rows = config.environments.map((env) => `        case .${env}: return ${literal(v, v.perEnv[env])}`).join('\n')
    return `    static let ${name}: ${swiftTypes[v.type]} = {\n        switch AppEnvironment.current {\n${rows}\n        }\n    }()`
  })
  const { api, ws, rt } = swiftLogicConfigExprs(config)
  const logicExt = includeLogic
    ? `\nextension AppConfig {\n    /// Configuration passed to the shared Rust crate (\`logic/\`) at app launch.\n    nonisolated static var logicSdkConfig: LogicSdkConfig {\n        LogicSdkConfig(\n            environment: AppEnvironment.current.rawValue,\n            apiBaseUrl: ${api},\n            wsUrl: ${ws},\n            realtimeEnabled: ${rt}\n        )\n    }\n}\n`
    : ''
  return `// ${banner(SOURCE)}
import Foundation

/// The environments this app can be built for. The active one is APP_ENVIRONMENT in Config/Debug.xcconfig
/// (development) and Config/Release.xcconfig (production). Override it with \`xcodebuild APP_ENVIRONMENT=staging\`.
nonisolated enum AppEnvironment: String, CaseIterable {
${cases}

    /// The environment this build was made for.
    static let current: AppEnvironment = {
${conditions}
        #else
        #error("APP_ENVIRONMENT must be one of: ${config.environments.join(', ')}. See Config/Debug.xcconfig and Config/Release.xcconfig.")
        #endif
    }()
}

/// Settings that differ per environment, shared with the Android and web apps.
nonisolated enum AppConfig {${members.length ? `\n${members.join('\n\n')}\n` : ''}}
${logicExt}`
}

/** @param {Config} config @param {boolean} includeLogic */
function kotlin(config, includeLogic) {
  const constant = (/** @type {string} */ env) => snakeKey(env).toUpperCase()
  const entries = config.environments.map((env) => `${constant(env)}(${kotlinString(env)})`).join(', ')
  const kotlinTypes = { string: 'String', url: 'String', boolean: 'Boolean', int: 'Int' }
  const literal = (/** @type {ConfigValue} */ v, /** @type {string | boolean | number} */ x) =>
    v.type === 'boolean' || v.type === 'int' ? String(x) : kotlinString(String(x))
  const members = sortedValues(config).map(([name, v]) => {
    const rows = config.environments
      .map((env) => `        AppEnvironment.${constant(env)} -> ${literal(v, v.perEnv[env])}`)
      .join('\n')
    return `    val ${name}: ${kotlinTypes[v.type]} = when (AppEnvironment.current) {\n${rows}\n    }`
  })
  const { api, ws, rt } = kotlinLogicConfigExprs(config)
  const logicExt = includeLogic
    ? `\n/** Configuration passed to the shared Rust crate (\`logic/\`) at app launch. */\nfun AppConfig.logicSdkConfig(): LogicSdkConfig = LogicSdkConfig(\n    environment = AppEnvironment.current.key,\n    apiBaseUrl = ${api},\n    wsUrl = ${ws},\n    realtimeEnabled = ${rt},\n)\n`
    : ''
  return `// ${banner(SOURCE)}
package app.generated

import app.BuildConfig

/** The environments this app can be built for. */
enum class AppEnvironment(val key: String) {
    ${entries};

    companion object {
        /**
         * The environment this build was made for: development for debug builds, production for release builds,
         * or whatever \`./gradlew -PappEnvironment=staging\` asked for.
         */
        val current: AppEnvironment = entries.firstOrNull { it.key == BuildConfig.APP_ENVIRONMENT }
            ?: error("APP_ENVIRONMENT is \\"\${BuildConfig.APP_ENVIRONMENT}\\". Use one of: ${config.environments.join(', ')}.")
    }
}

/** Settings that differ per environment, shared with the iOS and web apps. */
object AppConfig {${members.length ? `\n${members.join('\n\n')}\n` : ''}}
${logicExt}`
}

/** @param {Config} config @param {boolean} includeLogic */
function typescript(config, includeLogic) {
  const tsTypes = { string: 'string', url: 'string', boolean: 'boolean', int: 'number' }
  const names = JSON.stringify(config.environments)
  const members = sortedValues(config).map(([name, v]) => {
    const rows = config.environments.map((env) => `${env}: ${JSON.stringify(v.perEnv[env])}`).join(', ')
    return `  ${name}: pick<${tsTypes[v.type]}>({ ${rows} }),`
  })
  // The tsconfig has noUnusedLocals, so `pick` is only declared when something uses it.
  const pick = members.length
    ? '\nconst pick = <T>(values: Record<AppEnvironment, T>): T => values[environment]\n'
    : ''
  const { api, ws, rt } = tsLogicConfigExprs(config)
  const logicExt = includeLogic
    ? `\n/** Configuration values passed to \`configureLogicSdk\` in the shared Rust crate (\`logic/\`). */\nexport const logicSdkConfigValues: {\n  environment: AppEnvironment\n  apiBaseUrl: string | null\n  wsUrl: string | null\n  realtimeEnabled: boolean\n} = {\n  environment,\n  apiBaseUrl: ${api},\n  wsUrl: ${ws},\n  realtimeEnabled: ${rt},\n}\n`
    : ''
  return `// ${banner(SOURCE)}

/** The environments this app can be built for. */
export const environments = ${names} as const
export type AppEnvironment = (typeof environments)[number]

// "||" rather than "??": a variable that is set but empty (VITE_APP_ENVIRONMENT=) means "use the default".
const requested: string =
  import.meta.env.VITE_APP_ENVIRONMENT || (import.meta.env.DEV ? 'development' : 'production')
if (!(environments as readonly string[]).includes(requested)) {
  throw new Error(\`VITE_APP_ENVIRONMENT is "\${requested}". Use one of: ${config.environments.join(', ')}.\`)
}

/** The environment this build was made for: VITE_APP_ENVIRONMENT, else development when serving and production when built. */
export const environment = requested as AppEnvironment
${pick}
/** Settings that differ per environment, shared with the iOS and Android apps. */
export const AppConfig = {${members.length ? `\n${members.join('\n')}\n` : ''}} as const
${logicExt}`
}

// ---------- Secrets ----------

const LOCAL_NOTE = 'Local file: it holds secret values and is ignored by git.'

/** @param {Config} config @param {Record<string, string>} values */
function swiftSecrets(config, values) {
  const members = Object.entries(config.secrets)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name]) => `    static let ${name} = ${swiftString(values[name] ?? '')}`)
  return `// ${banner(SOURCE)}
// ${LOCAL_NOTE}

/// Secrets from .env when \`make gen\` ran. Keys without the ${PUBLIC_PREFIX} prefix.
nonisolated enum AppSecrets {
${members.join('\n')}
}
`
}

/** @param {Config} config @param {Record<string, string>} values */
function kotlinSecrets(config, values) {
  const members = Object.entries(config.secrets)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name]) => `    val ${name}: String = ${kotlinString(values[name] ?? '')}`)
  return `// ${banner(SOURCE)}
// ${LOCAL_NOTE}
package app.generated

/** Secrets from .env when \`make gen\` ran. Keys without the ${PUBLIC_PREFIX} prefix. */
object AppSecrets {
${members.join('\n')}
}
`
}

/** @param {Config} config */
function typescriptSecrets(config) {
  const sorted = sortedSecrets(config)
  const keys = sorted.map(([name, { envKey: key }]) => `  ${name}: ${JSON.stringify(key)},`).join('\n')
  const getters = sorted
    .map(([name]) => `  get ${name}(): string {\n    return secret('${name}')\n  },`)
    .join('\n')
  return `// ${banner(SOURCE)}
/// <reference types="node" />

/** The .env key of each secret. Public values use the ${PUBLIC_PREFIX} prefix and are not listed here. */
const keys = {
${keys}
} as const

function secret(name: keyof typeof keys): string {
  if (typeof window !== 'undefined') {
    throw new Error(\`AppSecrets.\${name} is server-only. Read it in a server function or API route, never in a component.\`)
  }
  const value = process.env[keys[name]]
  if (!value) {
    throw new Error(\`\${keys[name]} is not set. Add it to .env (see .env.example) or to the server's environment.\`)
  }
  return value
}

/** Server-only secrets, read from the environment when first used. Never import this from client code. */
export const AppSecrets = {
${getters}
}
`
}

/** Writes a public value back into .env form. @param {string | boolean | number} value */
function exampleValue(value) {
  const text = String(value)
  if (text === '' || /[\s#"'\\]/.test(text)) return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`
  return text
}

/** @param {Config} config */
function envExample(config) {
  const publicLines = sortedValues(config).flatMap(([, value]) =>
    config.environments.map((environment) => `${PUBLIC_PREFIX}${value.envKey}__${environment}=${exampleValue(value.perEnv[environment])}`),
  )
  const secretLines = sortedSecrets(config).map(([, secret]) => `${secret.envKey}=`)
  return `# ${banner(SOURCE)}
# Public values use ${PUBLIC_PREFIX}<NAME>__<environment>. Every other key is a secret.
# .env overrides this file and is ignored by git. Secret values are left blank here.

${[...publicLines, ...secretLines].join('\n')}
`
}
