// @ts-check
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { capture, runInherit } from '../lib/exec.js'
import { copyTemplate } from '../lib/fsutil.js'
import { npmInstallArgs } from '../lib/npm.js'
import { CliError, color, log } from '../lib/log.js'
import { extractBlock, hashContent, readLock, writeLock } from '../lib/managed.js'
import { knownMigrationIds } from '../migrations/registry.js'
import { isLocalCheckout, PACKAGE_DIR, packCheckout, packageVersion, templateDir } from '../lib/project.js'
import { findAndroidSdk, writeLocalProperties } from '../lib/toolchains.js'
import {
  CLI_DEFAULT_ID_DOMAIN,
  derivedIdentity,
  doctorChecks,
} from '../lib/create-schema.js'
import { normalizePlatforms, parseLogicFlag, PLATFORM_IDS, readApp, validateApp } from '../codegen/app.js'
import { formatPlatformList } from '../lib/platform-prompt.js'
import { gen } from './gen.js'
import { parity } from './parity.js'

export { doctorChecks }

/**
 * Creates a new project from the template.
 * @param {string} dir
 * @param {{ name?: string, id?: string, consistency?: string, platforms?: import('../codegen/app.js').PlatformId[], logic?: import('../codegen/app.js').LogicMode, install?: boolean, git?: boolean, link?: boolean }} options
 *   `link`: from a checkout, depend on the checkout itself (it follows whatever branch is open
 *   there) instead of a snapshot of it. For working on geeknative.
 *   `platforms`: which apps to keep. Omitted means all three (the non-interactive default).
 *   `logic`: shared Rust, or a view model in each app. Omitted means native (the non-interactive default).
 */
export async function create(dir, { name, id, consistency, platforms, logic, install = true, git = true, link = false }) {
  if (!dir) throw new CliError('Usage: geeknative create <folder> [--name "My App"] [--id com.example.myapp] [--platforms ios,android,web] [--logic native|shared] [--consistency <strict|adapted>]')
  const root = path.resolve(dir)
  if (existsSync(root) && readdirSync(root).length) throw new CliError(`${dir} already exists and isn't empty.`)

  const chosenConsistency = consistency ?? 'adapted'
  const chosenPlatforms = normalizePlatforms(platforms)
  const chosenLogic = logic === undefined ? 'native' : parseLogicFlag(logic)

  const derived = derivedIdentity(path.basename(root), { idDomain: CLI_DEFAULT_ID_DOMAIN })
  const slug = derived.slug
  const appName = name?.trim() || derived.name
  const appId = id ?? derived.id
  const version = packageVersion()

  // Fail before writing anything if the name, ID, consistency or platform list can't work.
  validateApp({ name: appName, id: appId, version: '1.0.0', build: 1, consistency: /** @type {any} */ (chosenConsistency), platforms: chosenPlatforms, logic: chosenLogic })

  log.step('create', `${appName} (${appId}) in ${dir}`)
  copyTemplate(templateDir(), root)
  omitPlatforms(root, chosenPlatforms)
  if (chosenLogic === 'native') applyNativeLogic(root, chosenPlatforms)

  // App identity: the one place the name and ID live. Platform copies in the starter stay in step.
  const appFile = path.join(root, 'contracts', 'app.json')
  const app = JSON.parse(readFileSync(appFile, 'utf8'))
  if (app.ios && typeof app.ios === 'object' && app.ios.bundleIdentifier) app.ios.bundleIdentifier = appId
  if (app.android && typeof app.android === 'object' && app.android.package) app.android.package = appId
  if (app.web && typeof app.web === 'object' && app.web.name) app.web.name = appName
  writeFileSync(appFile, `${JSON.stringify({ ...app, name: appName, id: appId, consistency: chosenConsistency, platforms: chosenPlatforms, logic: chosenLogic }, null, 2)}\n`)

  const pkgFile = path.join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  pkg.name = slug
  pkg.devDependencies.geeknative = isLocalCheckout() ? localDependency(root, link) : `^${version}`
  if (!chosenPlatforms.includes('web')) {
    pkg.workspaces = (pkg.workspaces ?? []).filter((/** @type {string} */ workspace) => workspace !== 'apps/web')
    if (!pkg.workspaces.length) delete pkg.workspaces
    delete pkg.scripts.dev
  }
  writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)

  const decisionsFile = path.join(root, 'spec', 'decisions.md')
  if (existsSync(decisionsFile)) {
    const today = new Date().toISOString().slice(0, 10)
    /** @type {Record<string, string>} */
    const rules = {
      strict: 'same features, screens and behavior on every platform, with native controls',
      adapted: 'same flows, data, copy and brand; n/a is allowed',
    }
    const entry = `\n## ${today}: Cross-platform consistency\n\nConfigured as **${chosenConsistency}**: ${rules[chosenConsistency] ?? chosenConsistency}.\n\n## ${today}: Platforms\n\nMaintaining **${formatPlatformList(chosenPlatforms)}**.\n`
    const content = readFileSync(decisionsFile, 'utf8')
    writeFileSync(decisionsFile, `${content.trimEnd()}\n${entry}`)
  }

  rewriteFeatureStatus(root, chosenPlatforms)

  for (const doc of ['README.md']) {
    const file = path.join(root, doc)
    if (existsSync(file)) writeFileSync(file, rewriteReadme(readFileSync(file, 'utf8').replaceAll('{{APP_NAME}}', appName), chosenPlatforms))
  }
  rewriteProjectDocs(root)

  gen(root, { quiet: true })
  parity(root)
  // Fresh projects are already at this CLI's shape; mark every known migration applied.
  writeLock(root, version, root, { migrations: knownMigrationIds() })
  if (chosenPlatforms.includes('android')) {
    const sdk = findAndroidSdk(root)
    if (sdk) writeLocalProperties(root, sdk)
  }
  log.ok('create', 'project files written')

  if (install) {
    const npmArgs = npmInstallArgs(root)
    log.step('install', `npm ${npmArgs[0]}…${npmArgs[0] === 'install' ? ' (first install: allow a minute)' : ''}`)
    if ((await runInherit('npm', npmArgs, { cwd: root })) !== 0) {
      log.warn('install', `npm ${npmArgs[0]} failed; run it again inside the project`)
    } else log.ok('install', 'dependencies installed')
  }

  if (git && capture('git', ['--version'])) {
    capture('git', ['init', '-q'], { cwd: root })
    capture('git', ['add', '-A'], { cwd: root })
    const committed = capture('git', ['commit', '-q', '-m', 'Initial commit from geeknative'], { cwd: root }) !== null
    log.ok('git', committed ? 'repository initialized with a first commit' : 'repository initialized (commit skipped: set git user.name and user.email)')
  }

  log.info(`
${color.bold('Next steps')}
  cd ${dir}
  make doctor          ${color.dim(`# checks ${doctorChecks(chosenPlatforms)}; FIX=1 installs what is missing`)}
  make check           ${color.dim(`# builds and tests ${formatPlatformList(chosenPlatforms)}`)}

Then open the folder in your coding agent (Claude Code, Codex, Cursor, Gemini CLI, ...)
and describe the app you want. AGENTS.md tells it how to build it for ${formatPlatformList(chosenPlatforms)}.
`)
}

/** @type {Record<import('../codegen/app.js').PlatformId, string>} */
const AGENT_FILES = { ios: 'ios-engineer.md', android: 'android-engineer.md', web: 'web-engineer.md' }

/**
 * Drops the crate, overlays the native Settings starter, then drops apps this project does not maintain.
 * The starter tree has every app, so the second pass removes the ones that were left out.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} platforms
 */
export function applyNativeLogic(root, platforms) {
  omitSharedLogic(root)
  omitPlatforms(root, platforms)
}

/**
 * Drops the crate, then overlays the native Settings starter.
 * @param {string} root
 */
function omitSharedLogic(root) {
  rmSync(path.join(root, 'core'), { recursive: true, force: true })
  for (const file of [
    'apps/ios/App/Generated/Logic.swift',
    'apps/ios/App/Generated/logic.swift',
    'apps/ios/App/Generated/LogicFFI.h',
    'apps/ios/App/Generated/LogicFFI.modulemap',
    'apps/ios/App/Core/LogicSdk.swift',
    'apps/ios/App/Core/LogicRealtime.swift',
    'apps/android/app/src/main/kotlin/app/generated/Logic.kt',
    'apps/android/app/src/main/kotlin/app/core/LogicSdk.kt',
    'apps/android/app/src/main/kotlin/app/core/LogicRealtime.kt',
  ]) {
    rmSync(path.join(root, file), { force: true })
  }
  rmSync(path.join(root, 'apps/ios/App/Generated/Rust'), { recursive: true, force: true })
  rmSync(path.join(root, 'apps/web/src/generated/logic'), { recursive: true, force: true })
  for (const file of ['apps/ios/Config/App.xcconfig', 'apps/ios/Config/AppTests.xcconfig', 'apps/ios/Config/AppUITests.xcconfig']) {
    stripLogicLink(path.join(root, file))
  }
  const starter = path.join(PACKAGE_DIR, 'native-starter')
  if (existsSync(starter)) copyTemplate(starter, root)
}

/** Drops the static library link and the LogicFFI module map. @param {string} file */
function stripLogicLink(file) {
  if (!existsSync(file)) return
  const next = readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => !/LOGIC_(DEVICE|SIMULATOR)|LogicFFI\.modulemap|shared Rust static library/.test(line))
    .join('\n')
  writeFileSync(file, next.endsWith('\n') ? next : `${next}\n`)
}

/**
 * Drops app folders, platform agents and their Claude hooks for apps the project will not maintain.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} platforms
 */
function omitPlatforms(root, platforms) {
  for (const platform of PLATFORM_IDS) {
    if (platforms.includes(platform)) continue
    rmSync(path.join(root, 'apps', platform), { recursive: true, force: true })
    rmSync(path.join(root, '.claude', 'agents', AGENT_FILES[platform]), { force: true })
  }
  const settingsFile = path.join(root, '.claude', 'settings.json')
  if (!existsSync(settingsFile)) return
  const settings = JSON.parse(readFileSync(settingsFile, 'utf8'))
  const hooks = settings.hooks?.SubagentStart
  if (Array.isArray(hooks)) {
    const kept = new Set(platforms.map((platform) => AGENT_FILES[platform].replace(/\.md$/, '')))
    settings.hooks.SubagentStart = hooks.filter((/** @type {{ matcher?: string }} */ hook) => kept.has(hook.matcher ?? ''))
  }
  writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`)
}

/**
 * Keeps each feature spec's status keys for the selected apps only.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} platforms
 */
function rewriteFeatureStatus(root, platforms) {
  const dir = path.join(root, 'spec', 'features')
  if (!existsSync(dir)) return
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.md') && !name.startsWith('_'))) {
    const full = path.join(dir, file)
    const text = readFileSync(full, 'utf8')
    const match = text.match(/^status:\n((?:  (?:ios|android|web): .*\n)+)/m)
    if (!match) continue
    /** @type {Record<string, string>} */
    const values = {}
    for (const line of match[1].split('\n')) {
      const row = line.match(/^  (ios|android|web): (.*)$/)
      if (row) values[row[1]] = row[2]
    }
    const next = `status:\n${platforms.map((platform) => `  ${platform}: ${values[platform] ?? 'planned'}`).join('\n')}\n`
    writeFileSync(full, text.replace(match[0], next))
  }
}

/**
 * Points the seeded README at the apps this project actually has.
 * @param {string} text
 * @param {import('../codegen/app.js').PlatformId[]} platforms
 */
export function rewriteReadme(text, platforms) {
  const list = formatPlatformList(platforms)
  let next = text
    .replace('Native iOS, Android and web apps', `Native ${list} apps`)
    .replace('builds and tests all three apps', `builds and tests ${list}`)
    .replace('`make doctor` checks Xcode, the Android SDK, Java and Node.', `\`make doctor\` checks ${doctorChecks(platforms, { java: true })}.`)
    .replace('apps/ios, apps/android, apps/web | The three native apps', `${platforms.map((platform) => `apps/${platform}`).join(', ')} | The native apps`)
  /** @type {Record<import('../codegen/app.js').PlatformId, string>} */
  const runRows = {
    ios: '| `make run-ios` | The iOS app in a simulator |\n',
    android: '| `make run-android` | The Android app on an emulator or connected device |\n',
    web: '| `make run-web` | The web app at http://localhost:3000 |\n',
  }
  for (const platform of PLATFORM_IDS) {
    if (!platforms.includes(platform)) next = next.replace(runRows[platform], '')
  }
  const runAll = '| `make run-all` | The web app, with keys to launch iOS and Android from the same terminal |\n'
  const natives = platforms.filter((platform) => platform !== 'web')
  if (!platforms.includes('web') || !natives.length) next = next.replace(runAll, '')
  else if (natives.length < 2) {
    next = next.replace(runAll, `| \`make run-all\` | The web app, with a key to launch ${formatPlatformList(natives)} from the same terminal |\n`)
  }
  return next
}

/** @type {Record<import('../codegen/app.js').PlatformId, string>} */
const STACKS = {
  ios: 'iOS (SwiftUI)',
  android: 'Android (Kotlin + Jetpack Compose)',
  web: 'web (React + TanStack Start)',
}

/** @type {Record<import('../codegen/app.js').PlatformId, string>} */
const PRODUCT_ROWS = {
  ios: '| iOS | SwiftUI | iOS 17 |\n',
  android: '| Android | Kotlin, Jetpack Compose | Android 7.0 (API 24) |\n',
  web: '| Web | React, TanStack Start | Safari 16.4, Chrome 111, Firefox 128 |\n',
}

/**
 * Drops apps this project does not maintain from the seeded root docs.
 * No-op when every app is selected and logic is shared, so that project matches the template.
 * A native project also drops the shared-Rust block, even when it keeps every app.
 * When a lockfile already exists, records the filtered AGENTS.md block as the installed copy.
 * @param {string} root
 */
export function rewriteProjectDocs(root) {
  /** @type {import('../codegen/app.js').AppIdentity} */
  let app
  try {
    app = readApp(root)
  } catch {
    return
  }
  const allPlatforms = app.platforms.length === PLATFORM_IDS.length
  if (allPlatforms && app.logic !== 'native') return
  const names = allPlatforms ? ['AGENTS.md'] : ['PRODUCT.md', 'DESIGN.md', 'AGENTS.md']
  for (const name of names) {
    const file = path.join(root, name)
    if (!existsSync(file)) continue
    writeFileSync(file, rewriteRootDoc(name, readFileSync(file, 'utf8'), app.platforms, app.logic))
  }
  const lock = readLock(root)
  const agents = path.join(root, 'AGENTS.md')
  if (!lock?.blocks?.['AGENTS.md'] || !existsSync(agents)) return
  const block = extractBlock(readFileSync(agents, 'utf8'))
  if (!block) return
  lock.blocks['AGENTS.md'] = hashContent(block)
  writeFileSync(path.join(root, '.geeknative', 'lock.json'), `${JSON.stringify(lock, null, 2)}\n`)
}

/**
 * @param {string} name
 * @param {string} text
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 * @param {import('../codegen/app.js').LogicMode} [logic]
 */
export function rewriteRootDoc(name, text, platforms, logic = 'shared') {
  if (name === 'PRODUCT.md') return rewriteProduct(text, platforms)
  if (name === 'DESIGN.md') return rewriteDesign(text, platforms)
  if (name === 'AGENTS.md') return rewriteAgents(text, platforms, logic)
  return text
}

/**
 * @param {string} text
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 */
function rewriteProduct(text, platforms) {
  let next = text
  for (const platform of PLATFORM_IDS) {
    if (!platforms.includes(platform)) next = next.replace(PRODUCT_ROWS[platform], '')
  }
  return next
}

/**
 * @param {string} text
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 */
function rewriteDesign(text, platforms) {
  return dropPlatformColumns(text, platforms).replace(
    'One font family for all three apps',
    'One font family for the apps in this project',
  )
}

/**
 * @param {string} text
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 * @param {import('../codegen/app.js').LogicMode} [logic]
 */
function rewriteAgents(text, platforms, logic = 'shared') {
  const stacks = PLATFORM_IDS.filter((platform) => platforms.includes(platform)).map((platform) => STACKS[platform])
  let next = text.replace(
    'iOS (SwiftUI), Android (Kotlin + Jetpack Compose) and web (React + TanStack Start)',
    joinList(stacks),
  )
  next = next.replace('`make build-ios`, `make build-android`, `make build-web`', commandList('make build', platforms))
  next = next.replace('`make check-ios`, `make check-android`, `make check-web`', commandList('make check', platforms))
  next = next.replace('`make run-ios`, `make run-android`, `make run-web`', commandList('make run', platforms))
  const runAll = '| `make run-all` | Starts the web dev server and launches iOS or Android from the same terminal (`HOT=1` or the `hot` goal hot-reloads native apps; otherwise `r` rebuilds them. Make rejects `--hot`) |\n'
  const natives = platforms.filter((platform) => platform !== 'web')
  if (!platforms.includes('web') || !natives.length) next = next.replace(runAll, '')
  else if (natives.length < 2) next = next.replace('launches iOS or Android', `launches ${formatPlatformList(natives)}`)
  if (logic === 'native') {
    next = next.replace(/<!-- shared-logic:begin -->[\s\S]*?<!-- shared-logic:end -->\n*/, '')
    next = next.replace(/^\| `make packages` \|.*\n/m, '')
    next = next.replace(/^\| `make add-package CRATE=geeknative-location` \|.*\n/m, '')
    next = next.replace(
      'When it is `shared`, product state lives in `core/crates/modules/<name>`, re-exported with `pub use <name>::*` from `core/crates/app/src/lib.rs`: a pure `load` and `reduce` the view models render and apply, without deciding transitions themselves. ',
      '',
    )
    next = next.replace(
      ' Do not edit `logic` by hand. Run `geeknative logic native` or `geeknative logic shared`, then follow `.geeknative/playbooks/logic.md`.',
      '',
    )
    next = next.replace(
      '`core/crates/modules/<name>`, re-exported with `pub use <name>::*` from `core/crates/app/src/lib.rs`. Pure helpers used by two modules go in `core/crates/shared`. Backend calls go in `core/crates/services/src/api`. The file layout and dependency rules are in `.geeknative/playbooks/logic.md`. When `logic` is `native`, each app\'s `<Name>ViewModel`.',
      'Each app\'s `<Name>ViewModel`.',
    )
    next = next.replace(
      'When `logic` is `shared`, it also reads `core/crates/app/src/lib.rs` and the feature modules it re-exports and, through the geeknative-logic SDK, writes the bindings under `core/bindings` and stamps that SDK version, then `Logic.kt`, `Logic.swift`, and the web glue under `apps/web/src/generated/logic/`. One crate still builds one library. For each `<Name>Store` it writes `<Name>ViewModel` and the `<Name>Repository` interface (`<Name>ViewModelProvider`, `use<Name>State`, and `use<Name>Actions` on web) beside that feature\'s screen. ',
      '',
    )
    next = next.replace(', or, when `logic` is `shared`, the Rust', '')
    next = next.replace(' When `logic` is `shared`, also compiles the `core/` workspace', '')
    next = next.replace(
      ' When `logic` is `shared` and the user drops an OpenAPI 3.1 document, run `geeknative import-api <file>` (or `make import-api SPEC=<file>`). A `native` project does not call `import-api`. That writes `core/crates/services/src/api/endpoints/<segment>.rs` and `core/crates/services/src/api/dto/`, with a `pub async fn` per operation calling `crate::api::client`, and adds `pub use services::api;` to `core/crates/app/src/lib.rs`. Do not write those HTTP functions by hand. Then run `make gen`. Call the generated function from a repository only after `apiBaseUrl` is set. Do not add `contracts/api/`. Do not create `core/crates/sdk` unless a second consumer needs that client without this app\'s services. The rule is in `.geeknative/playbooks/logic.md`.',
      '',
    )
  }
  return next
}

/**
 * @param {string} prefix
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 */
function commandList(prefix, platforms) {
  return PLATFORM_IDS.filter((platform) => platforms.includes(platform)).map((platform) => `\`${prefix}-${platform}\``).join(', ')
}

/** "X, Y and Z". @param {readonly string[]} parts */
function joinList(parts) {
  if (parts.length <= 1) return parts[0] ?? ''
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

/**
 * Drops iOS, Android, or Web columns from the Tokens and Components tables.
 * @param {string} text
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 */
function dropPlatformColumns(text, platforms) {
  /** @type {number[] | null} */
  let keep = null
  return text.split('\n').map((line) => {
    if (keep && !line.startsWith('|')) keep = null
    const header = line.startsWith('| Token |') || line.startsWith('| Pattern |')
    if (!header && !(keep && line.startsWith('|'))) return line
    const cells = splitRow(line)
    if (header) {
      keep = cells.flatMap((cell, index) => {
        const platform = platformOfHeader(cell)
        return index === 0 || platform == null || platforms.includes(platform) ? [index] : []
      })
    }
    return joinRow((keep ?? []).map((index) => cells[index] ?? ''))
  }).join('\n')
}

/** @param {string} line */
function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

/** @param {string[]} cells */
function joinRow(cells) {
  return `| ${cells.join(' | ')} |`
}

/** @param {string} cell @returns {import('../codegen/app.js').PlatformId | null} */
function platformOfHeader(cell) {
  if (cell === 'iOS') return 'ios'
  if (cell === 'Android') return 'android'
  if (cell === 'Web' || cell.startsWith('Web ')) return 'web'
  return null
}

/**
 * How a project created from a geeknative checkout depends on it: a snapshot of the checkout in
 * .geeknative/ (pinned, so switching branches there never changes this project), or with `link`
 * the checkout itself.
 * @param {string} root
 * @param {boolean} link
 */
function localDependency(root, link) {
  if (link) {
    log.warn('geeknative', `linked to ${PACKAGE_DIR}: this project uses whatever branch is checked out there`)
    return `file:${PACKAGE_DIR}`
  }
  const dir = path.join(root, '.geeknative')
  mkdirSync(dir, { recursive: true })
  const snapshot = packCheckout(dir)
  const source = snapshot.commit ? ` (${snapshot.branch ?? 'detached'} at ${snapshot.commit}${snapshot.dirty ? ', with uncommitted changes' : ''})` : ''
  log.ok('geeknative', `pinned to a snapshot of the local checkout${source}: .geeknative/${snapshot.file}`)
  return `file:.geeknative/${snapshot.file}`
}
