// @ts-check
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { capture, runInherit } from '../lib/exec.js'
import { copyTemplate } from '../lib/fsutil.js'
import { CliError, color, log } from '../lib/log.js'
import { writeLock } from '../lib/managed.js'
import { knownMigrationIds } from '../migrations/registry.js'
import { isLocalCheckout, PACKAGE_DIR, packCheckout, packageVersion, templateDir } from '../lib/project.js'
import { findAndroidSdk, writeLocalProperties } from '../lib/toolchains.js'
import { normalizePlatforms, PLATFORM_IDS, validateApp } from '../codegen/app.js'
import { formatPlatformList } from '../lib/platform-prompt.js'
import { gen } from './gen.js'
import { parity } from './parity.js'

/**
 * Creates a new project from the template.
 * @param {string} dir
 * @param {{ name?: string, id?: string, consistency?: string, platforms?: import('../codegen/app.js').PlatformId[], install?: boolean, git?: boolean, link?: boolean }} options
 *   `link`: from a checkout, depend on the checkout itself (it follows whatever branch is open
 *   there) instead of a snapshot of it. For working on geeknative.
 *   `platforms`: which apps to keep. Omitted means all three (the non-interactive default).
 */
export async function create(dir, { name, id, consistency, platforms, install = true, git = true, link = false }) {
  if (!dir) throw new CliError('Usage: geeknative create <folder> [--name "My App"] [--id com.example.myapp] [--platforms ios,android,web] [--consistency <strict|adapted>]')
  const root = path.resolve(dir)
  if (existsSync(root) && readdirSync(root).length) throw new CliError(`${dir} already exists and isn't empty.`)

  const chosenConsistency = consistency ?? 'adapted'
  const chosenPlatforms = normalizePlatforms(platforms)

  const slug = path.basename(root).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app'
  const appName = name?.trim() || titleCase(slug)
  const appId = id ?? `com.example.${slug.replace(/-/g, '')}`
  const version = packageVersion()

  // Fail before writing anything if the name, ID, consistency or platform list can't work.
  validateApp({ name: appName, id: appId, version: '1.0.0', build: 1, consistency: /** @type {any} */ (chosenConsistency), platforms: chosenPlatforms })

  log.step('create', `${appName} (${appId}) in ${dir}`)
  copyTemplate(templateDir(), root)
  omitPlatforms(root, chosenPlatforms)

  // App identity: the one place the name and ID live. Platform copies in the starter stay in step.
  const appFile = path.join(root, 'contracts', 'app.json')
  const app = JSON.parse(readFileSync(appFile, 'utf8'))
  if (app.ios && typeof app.ios === 'object' && app.ios.bundleIdentifier) app.ios.bundleIdentifier = appId
  if (app.android && typeof app.android === 'object' && app.android.package) app.android.package = appId
  if (app.web && typeof app.web === 'object' && app.web.name) app.web.name = appName
  writeFileSync(appFile, `${JSON.stringify({ ...app, name: appName, id: appId, consistency: chosenConsistency, platforms: chosenPlatforms }, null, 2)}\n`)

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
    log.step('install', 'npm install…')
    if ((await runInherit('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: root })) !== 0) {
      log.warn('install', 'npm install failed; run it again inside the project')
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
function rewriteReadme(text, platforms) {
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

/**
 * Toolchains `make doctor` checks for these apps: Xcode, the Android SDK, then Node.
 * Java is included only for the README, and only when Android is selected.
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 * @param {{ java?: boolean }} [options]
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

/** @param {string} slug */
const titleCase = (slug) => slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
