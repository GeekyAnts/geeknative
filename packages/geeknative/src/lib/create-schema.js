// @ts-check

/**
 * Shared `geeknative create` configuration schema, identity derivation,
 * validation rules, and CLI command builder.
 *
 * Kept free of Node-only built-ins so both the CLI (`packages/geeknative`)
 * and the web configurator (`website`) consume the exact same source of truth.
 */

export const PLATFORM_IDS = /** @type {const} */ (['ios', 'android', 'web'])
export const LOGIC_MODES = /** @type {const} */ (['native', 'shared'])
export const CONSISTENCY_LEVELS = /** @type {const} */ (['adapted', 'strict'])
export const RUNNER_MODES = /** @type {const} */ (['npm', 'npx'])

export const CLI_DEFAULT_ID_DOMAIN = 'com.example'
export const WEB_DEFAULT_ID_DOMAIN = 'com.acme'

/**
 * @typedef {(typeof PLATFORM_IDS)[number]} PlatformId
 * @typedef {(typeof LOGIC_MODES)[number]} LogicMode
 * @typedef {(typeof CONSISTENCY_LEVELS)[number]} ConsistencyLevel
 * @typedef {(typeof RUNNER_MODES)[number]} RunnerMode
 * @typedef {'project' | 'platforms' | 'logic' | 'consistency' | 'setup'} CreateSectionId
 */

/**
 * @typedef {{
 *   folder: string,
 *   name: string,
 *   id: string,
 *   platforms: PlatformId[],
 *   logic: LogicMode,
 *   consistency: ConsistencyLevel,
 *   runner: RunnerMode,
 *   install: boolean,
 *   git: boolean,
 * }} CreateConfig
 */

/**
 * @typedef {{
 *   folder?: string,
 *   name?: string,
 *   id?: string,
 *   platforms?: string,
 *   logic?: string,
 *   consistency?: string,
 * }} CreateConfigErrors
 */

/**
 * @typedef {{
 *   key: 'name' | 'id' | 'platforms' | 'logic' | 'consistency' | 'install' | 'git' | 'link',
 *   cliFlag: string,
 *   parseArgsKey: string,
 *   parseArgsType: 'string' | 'boolean',
 *   section: CreateSectionId,
 *   values?: readonly string[],
 *   defaultValue?: unknown,
 *   cliOnly?: boolean,
 *   summary: string,
 * }} CreateOptionDescriptor
 */

/** @type {readonly CreateOptionDescriptor[]} */
export const CREATE_OPTIONS_SCHEMA = [
  {
    key: 'name',
    cliFlag: '--name',
    parseArgsKey: 'name',
    parseArgsType: 'string',
    section: 'project',
    summary: 'Display name written to contracts/app.json.',
  },
  {
    key: 'id',
    cliFlag: '--id',
    parseArgsKey: 'id',
    parseArgsType: 'string',
    section: 'project',
    summary: 'Reverse-DNS identifier used for iOS bundle ID and Android application ID.',
  },
  {
    key: 'platforms',
    cliFlag: '--platforms',
    parseArgsKey: 'platforms',
    parseArgsType: 'string',
    section: 'platforms',
    values: PLATFORM_IDS,
    defaultValue: PLATFORM_IDS,
    summary: 'Selected app targets. Passing this skips the interactive platform prompt.',
  },
  {
    key: 'logic',
    cliFlag: '--logic',
    parseArgsKey: 'logic',
    parseArgsType: 'string',
    section: 'logic',
    values: LOGIC_MODES,
    defaultValue: 'native',
    summary: 'Where product state lives. Passing this skips the interactive state prompt.',
  },
  {
    key: 'consistency',
    cliFlag: '--consistency',
    parseArgsKey: 'consistency',
    parseArgsType: 'string',
    section: 'consistency',
    values: CONSISTENCY_LEVELS,
    defaultValue: 'adapted',
    summary: 'Cross-platform feature parity rule enforced by geeknative lint.',
  },
  {
    key: 'install',
    cliFlag: '--no-install',
    parseArgsKey: 'no-install',
    parseArgsType: 'boolean',
    section: 'setup',
    defaultValue: true,
    summary: 'Skips npm install after project files are written.',
  },
  {
    key: 'git',
    cliFlag: '--no-git',
    parseArgsKey: 'no-git',
    parseArgsType: 'boolean',
    section: 'setup',
    defaultValue: true,
    summary: 'Skips git init and the initial commit.',
  },
  {
    key: 'link',
    cliFlag: '--link',
    parseArgsKey: 'link',
    parseArgsType: 'boolean',
    section: 'setup',
    defaultValue: false,
    cliOnly: true,
    summary: 'From a geeknative checkout, links directly instead of pinning a snapshot.',
  },
]

/**
 * Builds `node:util` `parseArgs` option descriptors for `geeknative create`.
 * @returns {Record<string, { type: 'string' | 'boolean' }>}
 */
export function createParseArgsOptions() {
  /** @type {Record<string, { type: 'string' | 'boolean' }>} */
  const out = {}
  for (const option of CREATE_OPTIONS_SCHEMA) {
    out[option.parseArgsKey] = { type: option.parseArgsType }
  }
  return out
}

/** @type {CreateConfig} */
export const DEFAULT_CREATE_CONFIG = {
  folder: 'my-app',
  name: 'My App',
  id: 'com.acme.myapp',
  platforms: [...PLATFORM_IDS],
  logic: 'native',
  consistency: 'adapted',
  runner: 'npm',
  install: true,
  git: true,
}

export const FOLDER_PATTERN = /^(?:\.\/)?[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/
export const ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/

/**
 * Last path segment, slugged the way `geeknative create` names `package.json`.
 * @param {string} folder
 * @returns {string}
 */
export function slugFromFolder(folder) {
  const base = folder.trim().split(/[/\\]/).filter(Boolean).at(-1) ?? ''
  return base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app'
}

/**
 * Title-cases a hyphenated slug (`my-cool-app` -> `My Cool App`).
 * @param {string} slug
 * @returns {string}
 */
export function titleCaseSlug(slug) {
  const words = slug.split('-').filter(Boolean)
  if (!words.length) return 'App'
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ')
}

/**
 * Produces a valid reverse-DNS final segment from a slug.
 * Prefixes `app` when the slug starts with a digit so derived IDs always pass `ID_PATTERN`.
 * @param {string} slug
 * @returns {string}
 */
export function sanitizeIdSegment(slug) {
  const compact = slug.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'app'
  return /^[a-z]/.test(compact) ? compact : `app${compact}`
}

/**
 * Builds a default reverse-DNS app ID from a slug.
 * @param {string} slug
 * @param {string} [domain]
 * @returns {string}
 */
export function defaultAppId(slug, domain = WEB_DEFAULT_ID_DOMAIN) {
  return `${domain}.${sanitizeIdSegment(slug)}`
}

/**
 * Derives display name, app ID, and package slug from a folder path.
 * @param {string} folder
 * @param {{ idDomain?: string }} [options]
 * @returns {{ slug: string, name: string, id: string }}
 */
export function derivedIdentity(folder, { idDomain = WEB_DEFAULT_ID_DOMAIN } = {}) {
  const slug = slugFromFolder(folder)
  return {
    slug,
    name: titleCaseSlug(slug),
    id: defaultAppId(slug, idDomain),
  }
}

/**
 * Validates a target folder path for the web builder and CLI helpers.
 * @param {string} folder
 * @returns {string | undefined}
 */
export function validateFolder(folder) {
  const trimmed = folder.trim()
  if (!trimmed) return 'Enter a project folder name, like my-app.'
  if (/\s/.test(trimmed)) return 'Folder paths should not contain spaces. Use hyphens instead, like my-app.'
  if (trimmed.startsWith('-')) return 'Folder name must start with a letter or number, not a hyphen.'
  if (trimmed.split('/').some((part) => part === '..')) return 'Use a folder inside the current directory without "..".'
  if (!FOLDER_PATTERN.test(trimmed)) {
    return 'Use letters, numbers, dots, underscores, or hyphens, like my-app.'
  }
  return undefined
}

/**
 * Validates a display name using the same rule as `contracts/app.json`.
 * @param {unknown} name
 * @returns {string | undefined}
 */
export function validateDisplayName(name) {
  if (typeof name !== 'string' || !name.trim()) {
    return 'Enter a display name, like My App.'
  }
  if (/[\r\n$]|\/\//.test(name)) {
    return 'Use a display name without "$", "//", or line breaks.'
  }
  return undefined
}

/**
 * Validates a reverse-DNS app identifier with actionable error messages.
 * @param {unknown} id
 * @returns {string | undefined}
 */
export function validateAppId(id) {
  if (typeof id !== 'string' || !id.trim()) {
    return 'Enter a reverse-DNS app ID, like com.acme.myapp.'
  }
  const trimmed = id.trim()
  if (trimmed.includes('-')) {
    return 'App IDs cannot contain hyphens. Remove "-" or use underscores, like com.acme.myapp.'
  }
  const segments = trimmed.split('.')
  if (segments.length < 2 || segments.some((part) => !part)) {
    return 'Use at least two dot-separated segments, like com.acme.myapp.'
  }
  if (segments.some((part) => !/^[a-zA-Z]/.test(part))) {
    return 'Each dot-separated segment must start with a letter, like com.acme.myapp.'
  }
  if (!ID_PATTERN.test(trimmed)) {
    return 'Use only letters, numbers, and underscores in each segment, like com.acme.myapp.'
  }
  return undefined
}

/**
 * @param {string} value
 * @returns {value is PlatformId}
 */
export function isPlatformId(value) {
  return /** @type {readonly string[]} */ (PLATFORM_IDS).includes(value)
}

/**
 * @param {string} value
 * @returns {value is LogicMode}
 */
export function isLogicMode(value) {
  return /** @type {readonly string[]} */ (LOGIC_MODES).includes(value)
}

/**
 * @param {string} value
 * @returns {value is ConsistencyLevel}
 */
export function isConsistencyLevel(value) {
  return /** @type {readonly string[]} */ (CONSISTENCY_LEVELS).includes(value)
}

/**
 * Checks a platform list and returns it in canonical `PLATFORM_IDS` order.
 * A missing list means all three, so projects created before the field existed stay unchanged.
 * @param {unknown} value
 * @param {string} [where]
 * @param {new (message: string) => Error} [ErrorType]
 * @returns {PlatformId[]}
 */
export function normalizePlatforms(value, where = 'contracts/app.json', ErrorType = Error) {
  if (value === undefined) return [...PLATFORM_IDS]
  if (!Array.isArray(value) || value.some((platform) => typeof platform !== 'string')) {
    throw new ErrorType(`${where} "platforms" must be a list of "ios", "android" and "web", with at least one.`)
  }
  const unknown = value.filter((platform) => !isPlatformId(platform))
  if (unknown.length) {
    throw new ErrorType(`${where} "platforms" has ${unknown.map((platform) => JSON.stringify(platform)).join(', ')}. Use "ios", "android" and "web".`)
  }
  const platforms = PLATFORM_IDS.filter((platform) => value.includes(platform))
  if (!platforms.length) throw new ErrorType(`${where} "platforms" must include at least one of "ios", "android" and "web".`)
  if (platforms.length !== value.length) {
    throw new ErrorType(`${where} "platforms" lists a platform more than once.`)
  }
  return [...platforms]
}

/**
 * Parses `--platforms ios,web`.
 * @param {string} text
 * @param {new (message: string) => Error} [ErrorType]
 * @returns {PlatformId[]}
 */
export function parsePlatformsFlag(text, ErrorType = Error) {
  const parts = text.split(',').map((part) => part.trim()).filter(Boolean)
  return normalizePlatforms(parts, '--platforms', ErrorType)
}

/**
 * A missing field in `contracts/app.json` means `shared`, so projects created before the field existed keep their crate.
 * @param {unknown} value
 * @param {string} [where]
 * @param {new (message: string) => Error} [ErrorType]
 * @returns {LogicMode}
 */
export function normalizeLogic(value, where = 'contracts/app.json', ErrorType = Error) {
  if (value === undefined) return 'shared'
  if (value !== 'native' && value !== 'shared') {
    throw new ErrorType(`${where} "logic", when given, must be "native" or "shared".`)
  }
  return value
}

/**
 * Parses `--logic native` or `--logic shared`.
 * @param {string} text
 * @param {new (message: string) => Error} [ErrorType]
 * @returns {LogicMode}
 */
export function parseLogicFlag(text, ErrorType = Error) {
  const value = text.trim()
  if (value !== 'native' && value !== 'shared') throw new ErrorType('--logic must be "native" or "shared".')
  return value
}

/**
 * Validates consistency level (`adapted` or `strict`).
 * @param {unknown} value
 * @param {string} [where]
 * @param {new (message: string) => Error} [ErrorType]
 * @returns {ConsistencyLevel}
 */
export function normalizeConsistency(value, where = 'contracts/app.json', ErrorType = Error) {
  const consistency = value ?? 'adapted'
  if (typeof consistency !== 'string' || !isConsistencyLevel(consistency)) {
    throw new ErrorType(`${where} "consistency", when given, must be "strict" or "adapted".`)
  }
  return consistency
}

/**
 * Validates the full interactive create configuration and returns per-field errors.
 * @param {CreateConfig} config
 * @returns {CreateConfigErrors}
 */
export function validateCreateConfig(config) {
  /** @type {CreateConfigErrors} */
  const errors = {}

  const folderError = validateFolder(config.folder)
  if (folderError) errors.folder = folderError

  const nameError = validateDisplayName(config.name)
  if (nameError) errors.name = nameError

  const idError = validateAppId(config.id)
  if (idError) errors.id = idError

  if (!Array.isArray(config.platforms) || !config.platforms.length) {
    errors.platforms = 'Keep at least one platform selected.'
  } else {
    try {
      normalizePlatforms(config.platforms, '--platforms')
    } catch (error) {
      errors.platforms = error instanceof Error ? error.message : 'Choose valid platforms.'
    }
  }

  if (!isLogicMode(config.logic)) {
    errors.logic = 'Choose "native" or "shared" for product state.'
  }

  if (!isConsistencyLevel(config.consistency)) {
    errors.consistency = 'Choose "adapted" or "strict" for consistency.'
  }

  return errors
}

/**
 * @param {CreateConfigErrors} errors
 * @returns {boolean}
 */
export function createConfigValid(errors) {
  return !errors.folder && !errors.name && !errors.id && !errors.platforms && !errors.logic && !errors.consistency
}

/**
 * Quotes a shell argument when needed.
 * @param {string} value
 * @returns {string}
 */
export function shellQuote(value) {
  if (/^[A-Za-z0-9._@/:-]+$/.test(value)) return value
  return `"${value.replace(/[\\"$`]/g, (ch) => `\\${ch}`)}"`
}

/**
 * @typedef {{
 *   key: 'name' | 'id' | 'platforms' | 'logic' | 'consistency' | 'install' | 'git',
 *   flag: string,
 *   value?: string,
 *   quotedValue?: string,
 *   raw: string,
 *   isModified: boolean,
 *   section: CreateSectionId,
 *   summary: string,
 * }} BuiltCommandFlag
 */

/**
 * @typedef {{
 *   runner: RunnerMode,
 *   folder: string,
 *   quotedFolder: string,
 *   head: string,
 *   args: string[],
 *   flags: BuiltCommandFlag[],
 *   line: string,
 *   script: string,
 * }} BuiltCreateCommand
 */

/**
 * Builds the CLI command and structured token metadata for `geeknative create`.
 * Always passes `--platforms` and `--logic` so running the command in a terminal
 * executes immediately without interactive prompts.
 *
 * @param {CreateConfig} config
 * @returns {BuiltCreateCommand}
 */
export function buildCreateCommand(config) {
  const rawFolder = config.folder.trim() || DEFAULT_CREATE_CONFIG.folder
  const quotedFolder = shellQuote(rawFolder)
  const derived = derivedIdentity(rawFolder)

  const rawName = config.name.trim() || derived.name
  const quotedName = shellQuote(rawName)

  const rawId = config.id.trim() || derived.id
  const quotedId = shellQuote(rawId)

  const platforms = PLATFORM_IDS.filter((id) => config.platforms.includes(id))
  const effectivePlatforms = platforms.length ? platforms : [...PLATFORM_IDS]
  const platformsCsv = effectivePlatforms.join(',')

  /** @type {BuiltCommandFlag[]} */
  const flags = [
    {
      key: 'name',
      flag: '--name',
      value: rawName,
      quotedValue: quotedName,
      raw: `--name ${quotedName}`,
      isModified: rawName !== derived.name,
      section: 'project',
      summary: rawName !== derived.name
        ? `Sets custom display name "${rawName}" in contracts/app.json.`
        : `Sets display name "${rawName}" derived from ${rawFolder}.`,
    },
    {
      key: 'id',
      flag: '--id',
      value: rawId,
      quotedValue: quotedId,
      raw: `--id ${quotedId}`,
      isModified: rawId !== derived.id,
      section: 'project',
      summary: `Sets iOS bundle ID and Android application ID to ${rawId}.`,
    },
    {
      key: 'platforms',
      flag: '--platforms',
      value: platformsCsv,
      quotedValue: platformsCsv,
      raw: `--platforms ${platformsCsv}`,
      isModified: effectivePlatforms.length !== PLATFORM_IDS.length,
      section: 'platforms',
      summary: effectivePlatforms.length === PLATFORM_IDS.length
        ? 'Includes iOS, Android, and web without opening the terminal picker.'
        : `Scaffolds only ${platformsCsv} and omits unselected app trees.`,
    },
    {
      key: 'logic',
      flag: '--logic',
      value: config.logic,
      quotedValue: config.logic,
      raw: `--logic ${config.logic}`,
      isModified: config.logic !== DEFAULT_CREATE_CONFIG.logic,
      section: 'logic',
      summary: config.logic === 'shared'
        ? 'Keeps the core/ Rust workspace and generates Swift, Kotlin, and WebAssembly bindings.'
        : 'Keeps view models native in each app and omits the Rust crate.',
    },
    {
      key: 'consistency',
      flag: '--consistency',
      value: config.consistency,
      quotedValue: config.consistency,
      raw: `--consistency ${config.consistency}`,
      isModified: config.consistency !== DEFAULT_CREATE_CONFIG.consistency,
      section: 'consistency',
      summary: config.consistency === 'strict'
        ? 'Requires every selected app to implement every feature (no n/a in specs).'
        : 'Shares flows, data, tokens, and copy while allowing platform-specific n/a specs.',
    },
  ]

  if (!config.install) {
    flags.push({
      key: 'install',
      flag: '--no-install',
      raw: '--no-install',
      isModified: true,
      section: 'setup',
      summary: 'Skips running npm install during setup.',
    })
  }

  if (!config.git) {
    flags.push({
      key: 'git',
      flag: '--no-git',
      raw: '--no-git',
      isModified: true,
      section: 'setup',
      summary: 'Skips git init and the initial commit.',
    })
  }

  /** @type {string[]} */
  const args = [rawFolder]
  for (const item of flags) {
    args.push(item.flag)
    if (item.value !== undefined) args.push(item.value)
  }

  const head = config.runner === 'npm'
    ? `npm create geeknative@latest ${quotedFolder} --`
    : `npx geeknative@latest create ${quotedFolder}`

  const lines = [
    `${head} \\`,
    ...flags.map((item, index) => (index === flags.length - 1 ? `  ${item.raw}` : `  ${item.raw} \\`)),
  ]

  return {
    runner: config.runner,
    folder: rawFolder,
    quotedFolder,
    head,
    args,
    flags,
    line: `${head} ${flags.map((item) => item.raw).join(' ')}`,
    script: lines.join('\n'),
  }
}

/**
 * Toolchains `make doctor` checks for these apps: Xcode, the Android SDK, then Node.
 * Java is included only for the README, and only when Android is selected.
 *
 * @param {readonly PlatformId[]} platforms
 * @param {{ java?: boolean }} [options]
 * @returns {string}
 */
export function doctorChecks(platforms, { java = false } = {}) {
  /** @type {string[]} */
  const parts = []
  if (platforms.includes('ios')) parts.push('Xcode')
  if (platforms.includes('android')) parts.push('the Android SDK')
  if (java && platforms.includes('android')) parts.push('Java')
  parts.push('Node')
  if (parts.length === 1) return parts[0]
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}
