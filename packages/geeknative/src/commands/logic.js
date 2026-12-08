// @ts-check
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseLogicFlag, readApp } from '../codegen/app.js'
import { CliError, log } from '../lib/log.js'
import { readLock } from '../lib/managed.js'
import { PACKAGE_DIR, templateDir } from '../lib/project.js'
import { applyNativeLogic } from './create.js'
import { gen } from './gen.js'
import { parity } from './parity.js'

/** Host files `make gen` does not write. Restored from the template only when they still match the native starter. */
const HOST_FILES = {
  ios: [
    'apps/ios/App/Core/LogicSdk.swift',
    'apps/ios/App/Core/LogicRealtime.swift',
    'apps/ios/App/Core/AppContainer.swift',
    'apps/ios/App/Core/RootView.swift',
    'apps/ios/App/Features/Settings/SettingsScreen.swift',
    'apps/ios/AppTests/SettingsTests.swift',
  ],
  android: [
    'apps/android/app/src/main/kotlin/app/core/LogicSdk.kt',
    'apps/android/app/src/main/kotlin/app/core/LogicRealtime.kt',
    'apps/android/app/src/main/kotlin/app/core/AppContainer.kt',
    'apps/android/app/src/main/kotlin/app/MainActivity.kt',
    'apps/android/app/src/main/kotlin/app/features/settings/SettingsScreen.kt',
    'apps/android/app/src/test/kotlin/app/features/settings/SettingsTest.kt',
  ],
  web: [
    'apps/web/src/core/AppContainer.ts',
    'apps/web/src/core/AppearanceEffect.tsx',
    'apps/web/src/features/settings/SettingsScreen.tsx',
    'apps/web/src/features/settings/settings.test.ts',
    'apps/web/src/testing/renderApp.tsx',
  ],
}

const XCCONFIGS = [
  'apps/ios/Config/App.xcconfig',
  'apps/ios/Config/AppTests.xcconfig',
  'apps/ios/Config/AppUITests.xcconfig',
]

const LOGIC_LINE = /LOGIC_(DEVICE|SIMULATOR)|LogicFFI\.modulemap|shared Rust static library/

/**
 * Switches product state between a view model in each app and the shared Rust crate.
 * Settings moves with the command. Other features are left for the logic playbook.
 * @param {string} root
 * @param {string[]} args
 */
export function switchLogic(root, args) {
  const requestedText = args.join(' ').trim()
  if (!requestedText) throw new CliError('Usage: geeknative logic <native|shared>')
  const requested = parseLogicFlag(requestedText)
  if (!readLock(root)) {
    throw new CliError('No .geeknative/lock.json. This folder was not created by geeknative (or the lockfile was deleted).')
  }

  const app = readApp(root)
  if (app.logic === requested) {
    throw new CliError(`This project already uses "logic": "${requested}".`)
  }
  if (requested === 'native' && app.sdks.length) {
    throw new CliError(`"logic": "native" cannot keep "sdks" (${app.sdks.join(', ')}). Remove them after those calls no longer live in logic/src/.`)
  }

  const kept = requested === 'shared' ? applySharedLogic(root, app.platforms) : []
  writeLogic(root, requested)
  appendDecision(root, requested)
  if (requested === 'native') applyNativeLogic(root, app.platforms)

  gen(root, { quiet: true })
  parity(root)

  const label = requested === 'shared' ? 'shared Rust' : 'separate on each app'
  log.ok('logic', `product state is now ${label}`)
  log.detail(requested === 'shared' ? 'Settings comes from logic/src/settings.rs.' : 'Settings is implemented in each app.')
  for (const file of kept) log.warn('logic', `${file} was edited, so it was left unchanged`)
}

/**
 * Puts the template crate and host files back. A crate already on disk is kept.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} platforms
 * @returns {string[]} host files left unchanged because they match neither starter nor template
 */
function applySharedLogic(root, platforms) {
  if (!existsSync(path.join(root, 'logic', 'Cargo.toml'))) {
    cpSync(path.join(templateDir(), 'logic'), path.join(root, 'logic'), {
      recursive: true,
      filter: (src) => !src.split(path.sep).includes('target'),
    })
  }
  /** @type {string[]} */
  const kept = []
  for (const platform of platforms) {
    for (const file of HOST_FILES[platform]) {
      if (!restoreHostFile(root, file)) kept.push(file)
    }
  }
  if (platforms.includes('ios')) {
    for (const file of XCCONFIGS) restoreLogicLink(root, file)
  }
  return kept
}

/**
 * Copies the template file when the project file is missing or still the native starter.
 * @param {string} root
 * @param {string} relative
 * @returns {boolean} true when the template file is now in place
 */
function restoreHostFile(root, relative) {
  const dest = path.join(root, relative)
  const incoming = path.join(templateDir(), relative)
  if (!existsSync(incoming)) return true
  const starter = path.join(PACKAGE_DIR, 'native-starter', relative)
  const current = existsSync(dest) ? readFileSync(dest) : null
  const starterBytes = existsSync(starter) ? readFileSync(starter) : null
  const templateBytes = readFileSync(incoming)
  if (!current || (starterBytes && current.equals(starterBytes))) {
    mkdirSync(path.dirname(dest), { recursive: true })
    copyFileSync(incoming, dest)
    return true
  }
  return current.equals(templateBytes)
}

/**
 * Puts the static library link and the LogicFFI module map back without touching other lines.
 * @param {string} root
 * @param {string} relative
 */
function restoreLogicLink(root, relative) {
  const file = path.join(root, relative)
  const templateFile = path.join(templateDir(), relative)
  if (!existsSync(file) || !existsSync(templateFile)) return
  const needed = readFileSync(templateFile, 'utf8').split('\n').filter((line) => LOGIC_LINE.test(line))
  const current = readFileSync(file, 'utf8').split('\n')
  const missing = needed.filter((line) => !current.includes(line))
  if (!missing.length) return
  const at = current.findIndex((line) => line.startsWith('// To run on a device'))
  const next = at === -1 ? [...current, ...missing] : [...current.slice(0, at), ...missing, '', ...current.slice(at)]
  writeFileSync(file, `${next.join('\n').replace(/\n*$/, '')}\n`)
}

/** @param {string} root @param {import('../codegen/app.js').LogicMode} logic */
function writeLogic(root, logic) {
  const file = path.join(root, 'contracts', 'app.json')
  const app = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, `${JSON.stringify({ ...app, logic }, null, 2)}\n`)
}

/** @param {string} root @param {import('../codegen/app.js').LogicMode} logic */
function appendDecision(root, logic) {
  const file = path.join(root, 'spec', 'decisions.md')
  if (!existsSync(file)) return
  const today = new Date().toISOString().slice(0, 10)
  const label = logic === 'shared' ? 'shared Rust' : 'separate on each app'
  const entry = `\n## ${today}: Logic\n\nProduct state is now **${label}**.\n`
  writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}\n${entry}`)
}
