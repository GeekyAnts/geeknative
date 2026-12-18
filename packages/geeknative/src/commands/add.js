// @ts-check
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parsePlatformsFlag, PLATFORM_IDS, readApp } from '../codegen/app.js'
import { readInstalledPackages } from '../codegen/packages.js'
import { copyTemplate } from '../lib/fsutil.js'
import { CliError, color, log } from '../lib/log.js'
import { extractBlock, managedHashes, readLock, replaceBlock } from '../lib/managed.js'
import { formatPlatformList } from '../lib/platform-prompt.js'
import { templateDir } from '../lib/project.js'
import { findAndroidSdk, writeLocalProperties } from '../lib/toolchains.js'
import { linkPackages } from './add-package.js'
import { doctorChecks, rewriteReadme, rewriteRootDoc } from './create.js'
import { gen } from './gen.js'
import { parity } from './parity.js'

/** @type {Record<import('../codegen/app.js').PlatformId, string>} */
const AGENT_FILES = { ios: 'ios-engineer.md', android: 'android-engineer.md', web: 'web-engineer.md' }

/**
 * Copies apps that were left out at create back from this CLI's template.
 * The copied app is the starter. Features added since create stay planned on it.
 * @param {string} root
 * @param {string[]} args platform names, comma-separated or separate words
 */
export function add(root, args) {
  const requestedText = args.join(',').trim()
  if (!requestedText) throw new CliError('Usage: geeknative add <ios|android|web>[,...]')
  if (!readLock(root)) {
    throw new CliError('No .geeknative/lock.json. This folder was not created by geeknative (or the lockfile was deleted).')
  }

  const requested = parsePlatformsFlag(requestedText)
  const current = readApp(root).platforms
  const already = requested.filter((platform) => current.includes(platform))
  if (already.length) {
    throw new CliError(`${already.join(', ')} is already in this project. contracts/app.json platforms: ${current.join(', ')}.`)
  }

  const next = PLATFORM_IDS.filter((platform) => current.includes(platform) || requested.includes(platform))
  const template = templateDir()
  for (const platform of requested) copyPlatform(root, template, platform)

  const appFile = path.join(root, 'contracts', 'app.json')
  const app = JSON.parse(readFileSync(appFile, 'utf8'))
  writeFileSync(appFile, `${JSON.stringify({ ...app, platforms: next }, null, 2)}\n`)
  if (requested.includes('web')) restoreWebWorkspace(root)
  addFeatureStatus(root, template, requested)
  appendDecision(root, requested, next)
  restoreDocs(root, template, current, next)

  const installed = readInstalledPackages(root)
  if (installed.length) linkPackages(root, installed, requested, { install: true, quiet: true })

  gen(root, { quiet: true })
  parity(root)
  if (requested.includes('android')) {
    const sdk = findAndroidSdk(root)
    if (sdk) writeLocalProperties(root, sdk)
  }
  rememberAdded(root, requested)

  log.ok('add', `added ${formatPlatformList(requested)}`)
  log.detail('The added app is the starter (Home and Settings). Features added since create stay planned there until they are built.')
  log.info(`
${color.bold('Next steps')}
  make doctor          ${color.dim(`# checks ${doctorChecks(next)}; FIX=1 installs what is missing`)}
  make check           ${color.dim(`# builds and tests ${formatPlatformList(next)}`)}
`)
}

/**
 * @param {string} root
 * @param {string} template
 * @param {import('../codegen/app.js').PlatformId} platform
 */
function copyPlatform(root, template, platform) {
  copyTemplate(path.join(template, 'apps', platform), path.join(root, 'apps', platform))
  const agent = path.join('.claude', 'agents', AGENT_FILES[platform])
  const destination = path.join(root, agent)
  mkdirSync(path.dirname(destination), { recursive: true })
  copyFileSync(path.join(template, agent), destination)
  addEngineerHook(root, template, platform)
}

/**
 * @param {string} root
 * @param {string} template
 * @param {import('../codegen/app.js').PlatformId} platform
 */
function addEngineerHook(root, template, platform) {
  const settingsFile = path.join(root, '.claude', 'settings.json')
  if (!existsSync(settingsFile)) return
  const settings = JSON.parse(readFileSync(settingsFile, 'utf8'))
  const templateSettings = JSON.parse(readFileSync(path.join(template, '.claude', 'settings.json'), 'utf8'))
  const matcher = AGENT_FILES[platform].replace(/\.md$/, '')
  const incoming = templateSettings.hooks?.SubagentStart?.find((/** @type {{ matcher?: string }} */ hook) => hook.matcher === matcher)
  if (!incoming) return
  settings.hooks ??= {}
  const hooks = settings.hooks.SubagentStart ?? []
  if (!hooks.some((/** @type {{ matcher?: string }} */ hook) => hook.matcher === matcher)) hooks.push(incoming)
  const order = PLATFORM_IDS.map((id) => `${id}-engineer`)
  hooks.sort((/** @type {{ matcher?: string }} */ a, /** @type {{ matcher?: string }} */ b) => order.indexOf(a.matcher ?? '') - order.indexOf(b.matcher ?? ''))
  settings.hooks.SubagentStart = hooks
  writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`)
}

/** Puts the web workspace back when web was omitted at create. @param {string} root */
function restoreWebWorkspace(root) {
  const pkgFile = path.join(root, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  const workspaces = Array.isArray(pkg.workspaces) ? pkg.workspaces.filter((/** @type {string} */ workspace) => workspace !== 'apps/web') : []
  pkg.workspaces = [...workspaces, 'apps/web']
  pkg.scripts ??= {}
  pkg.scripts.dev = 'npm run dev --workspace apps/web'
  writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)
}

/**
 * Adds a status line for each new app. The template's status is kept when that feature
 * ships in the starter; a feature the project added is planned.
 * @param {string} root
 * @param {string} template
 * @param {import('../codegen/app.js').PlatformId[]} added
 */
function addFeatureStatus(root, template, added) {
  const dir = path.join(root, 'spec', 'features')
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.md') && !file.startsWith('_'))) {
    const full = path.join(dir, name)
    const text = readFileSync(full, 'utf8')
    const parsed = readStatus(text)
    if (!parsed) continue
    const fromTemplate = readStatus(existsSync(path.join(template, 'spec', 'features', name))
      ? readFileSync(path.join(template, 'spec', 'features', name), 'utf8')
      : '')
    for (const platform of added) parsed.values[platform] = fromTemplate?.values[platform] ?? 'planned'
    const status = `status:\n${PLATFORM_IDS.filter((platform) => parsed.values[platform] != null).map((platform) => `  ${platform}: ${parsed.values[platform]}`).join('\n')}\n`
    writeFileSync(full, text.replace(parsed.raw, status))
  }
}

/**
 * @param {string} text
 * @returns {{ raw: string, values: Record<string, string> } | null}
 */
function readStatus(text) {
  const match = text.match(/^status:\n((?:  (?:ios|android|web): .*\n)+)/m)
  if (!match) return null
  /** @type {Record<string, string>} */
  const values = {}
  for (const line of match[1].split('\n')) {
    const row = line.match(/^  (ios|android|web): (.*)$/)
    if (row) values[row[1]] = row[2]
  }
  return { raw: match[0], values }
}

/**
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} added
 * @param {import('../codegen/app.js').PlatformId[]} next
 */
function appendDecision(root, added, next) {
  const file = path.join(root, 'spec', 'decisions.md')
  if (!existsSync(file)) return
  const today = new Date().toISOString().slice(0, 10)
  const entry = `\n## ${today}: Platforms\n\nAdded **${formatPlatformList(added)}**. Now maintaining **${formatPlatformList(next)}**.\n`
  writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}\n${entry}`)
}

/**
 * AGENTS.md gets a fresh managed block, then the rewrite for the new list. Project rules stay.
 * README, PRODUCT, and DESIGN are replaced only when they still match what create wrote.
 * @param {string} root
 * @param {string} template
 * @param {import('../codegen/app.js').PlatformId[]} previous
 * @param {import('../codegen/app.js').PlatformId[]} next
 */
function restoreDocs(root, template, previous, next) {
  const name = readApp(root).name
  for (const doc of ['README.md', 'PRODUCT.md', 'DESIGN.md']) {
    const file = path.join(root, doc)
    if (!existsSync(file)) continue
    const source = readFileSync(path.join(template, doc), 'utf8')
    const current = readFileSync(file, 'utf8')
    if (current !== docFor(doc, source, previous, name)) {
      log.warn(doc, 'edited since create, so it was left unchanged')
      continue
    }
    writeFileSync(file, docFor(doc, source, next, name))
  }

  const agentsFile = path.join(root, 'AGENTS.md')
  if (!existsSync(agentsFile)) return
  const templateBlock = extractBlock(readFileSync(path.join(template, 'AGENTS.md'), 'utf8'))
  if (!templateBlock) return
  const replaced = replaceBlock(readFileSync(agentsFile, 'utf8'), templateBlock)
  writeFileSync(agentsFile, next.length === PLATFORM_IDS.length ? replaced : rewriteRootDoc('AGENTS.md', replaced, next))
}

/**
 * What create wrote for this doc at `platforms`, or the template text when every app was kept.
 * @param {string} doc
 * @param {string} source template text
 * @param {readonly import('../codegen/app.js').PlatformId[]} platforms
 * @param {string} appName
 */
function docFor(doc, source, platforms, appName) {
  if (doc === 'README.md') return rewriteReadme(source.replaceAll('{{APP_NAME}}', appName), platforms)
  if (platforms.length === PLATFORM_IDS.length) return source
  return rewriteRootDoc(doc, source, platforms)
}

/**
 * Records the new agent file and app AGENTS.md block. Leaves every other lock hash alone.
 * Also records the root AGENTS.md block, which restoreDocs rewrites.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} added
 */
function rememberAdded(root, added) {
  const lock = readLock(root)
  if (!lock) return
  const hashes = managedHashes(root)
  lock.files ??= {}
  lock.blocks ??= {}
  for (const platform of added) {
    const agent = `.claude/agents/${AGENT_FILES[platform]}`
    if (hashes.files[agent]) lock.files[agent] = hashes.files[agent]
    const block = `apps/${platform}/AGENTS.md`
    if (hashes.blocks[block]) lock.blocks[block] = hashes.blocks[block]
  }
  if (hashes.blocks['AGENTS.md']) lock.blocks['AGENTS.md'] = hashes.blocks['AGENTS.md']
  lock.files = sortRecord(lock.files)
  lock.blocks = sortRecord(lock.blocks)
  writeFileSync(path.join(root, '.geeknative', 'lock.json'), `${JSON.stringify(lock, null, 2)}\n`)
}

/** @param {Record<string, string>} object */
function sortRecord(object) {
  return Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)))
}
