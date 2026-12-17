// @ts-check
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { readApp } from '../codegen/app.js'
import { generateAll, staleFiles } from '../codegen/index.js'
import { LEGACY_APP_ICON } from '../codegen/assets.js'
import { readInstalledPackages } from '../codegen/packages.js'
import { readWidgets, syncWidgetProjectTargets } from '../codegen/widgets.js'
import { writeIfChanged } from '../lib/fsutil.js'
import { CliError, log } from '../lib/log.js'
import { formatPhases } from '../lib/timing.js'
import { saveFingerprint } from '../logic/fingerprint.js'
import { orchestrate } from '../logic/orchestrate.js'
import { renderPackageSwift } from './add-package.js'

/**
 * Regenerates platform code from contracts/ and, when logic/ is present, the shared Rust crate.
 * With `check`, writes no generated source and fails if anything is out of date.
 * Gitignored secret files are still written. Named platforms also receive their compiled libraries.
 * `platforms` is `ios`, `android`, and/or `web`. Plain gen does not cross-compile.
 * @param {string} root
 * @param {{ check?: boolean, quiet?: boolean, platforms?: string[], active?: boolean, androidAbi?: string }} [options]
 * @returns {{ changed: string[], removed: string[], timings: import('../lib/timing.js').Phase[] }}
 */
export function gen(root, { check = false, quiet = false, platforms = [], active = false, androidAbi } = {}) {
  // Quiet callers hide the file list, but the command still has to say it started.
  if (quiet) log.step('gen', check ? 'checking contracts and logic…' : 'updating contracts and logic…')
  const { outputs, warnings, assetWarnings } = generateAll(root)
  const app = readApp(root)
  const packages = readInstalledPackages(root)
  const widgets = readWidgets(root, app)
  const contracts = apply(root, outputs, { check })
  const projectSync = syncWidgetProjectTargets(root, widgets, app, packages, { check, renderPackageSwift })
  if (check && (contracts.changed.length || projectSync.changed.length)) {
    failOutOfDate([...contracts.changed, ...projectSync.changed])
  }

  const logic = orchestrate(root, { platforms, quiet, check, active, androidAbi })
  const bindings = apply(root, logic.sources, { check })
  const produced = new Set([
    ...outputs.map((output) => output.path),
    ...logic.sources.map((output) => output.path),
    ...logic.binaries,
    ...logic.kept,
  ])
  const removed = staleFiles(root, produced)

  let iconSource = 'assets/icon.png'
  try {
    iconSource = `assets/${readApp(root).icon.image}`
  } catch {
    // generateAll already reported the contract error when the file was the problem.
  }
  const legacyIcon = path.join(root, LEGACY_APP_ICON)
  const ownsLauncher = existsSync(path.join(root, iconSource))
  if (ownsLauncher && existsSync(legacyIcon) && !removed.includes(LEGACY_APP_ICON)) {
    removed.push(LEGACY_APP_ICON)
  }

  if (check && (bindings.changed.length || removed.length)) {
    failOutOfDate([...bindings.changed, ...removed])
  }
  if (!check) {
    for (const file of removed) {
      rmSync(path.join(root, file), { recursive: file === LEGACY_APP_ICON, force: true })
    }
    removeEmptyViewModelDirs(root)
  }

  const changed = check ? [] : [...contracts.changed, ...projectSync.changed, ...bindings.changed]
  const fileSummary = changed.length || removed.length
    ? `${changed.length} file${changed.length === 1 ? '' : 's'} updated${removed.length ? `, ${removed.length} removed` : ''}`
    : 'already up to date'
  const libraries = !check && logic.binaries.length
    ? `${logic.binaries.length} ${logic.binaries.length === 1 ? 'library' : 'libraries'}`
    : ''
  if (!quiet) {
    for (const warning of warnings) log.warn('secrets', warning)
    for (const warning of assetWarnings) log.warn('assets', warning)
    if (check) log.ok('contracts', 'valid, generated files up to date')
    else {
      log.ok('gen', fileSummary)
      for (const file of [...changed, ...removed]) log.detail(file)
    }
    if (logic.skipped) log.ok('logic', 'up to date')
    else if (logic.timings.length) log.ok('logic', formatPhases(logic.timings))
    if (libraries) {
      log.ok('logic', libraries)
      for (const file of logic.binaries) log.detail(file)
    }
  } else if (check) {
    log.ok('contracts', 'valid, generated files up to date')
  } else {
    log.ok('gen', libraries ? `${fileSummary}, ${libraries}` : fileSummary)
  }
  if (logic.inputs && logic.scope && (!logic.skipped || logic.tested)) {
    saveFingerprint(root, logic.inputs, logic.scope, logic.sources, logic.binaries, {
      merge: logic.merge || logic.skipped,
      tested: logic.tested,
    })
  }
  return { changed, removed: check ? [] : removed, timings: logic.timings }
}

/**
 * @param {string} root
 * @param {{ path: string, content: string | Buffer, local?: boolean }[]} outputs
 * @param {{ check: boolean }} options
 */
function apply(root, outputs, { check }) {
  /** @type {string[]} */
  const changed = []
  for (const output of outputs) {
    const file = path.join(root, output.path)
    if (output.local) {
      // Built from .env and gitignored (AppSecrets.*). Always written, even in check mode, so a fresh
      // clone compiles; never compared, because the committed tree can't contain it.
      const written = writeIfChanged(file, output.content)
      if (written && !check) changed.push(output.path)
      continue
    }
    if (check) {
      const next = typeof output.content === 'string' ? Buffer.from(output.content) : output.content
      if (!existsSync(file) || !readFileSync(file).equals(next)) changed.push(output.path)
    } else if (writeIfChanged(file, output.content)) {
      changed.push(output.path)
    }
  }
  return { changed }
}

/** The shared viewmodels folder is no longer written. Drop it once its files are gone. @param {string} root */
function removeEmptyViewModelDirs(root) {
  for (const dir of [
    'apps/ios/App/Generated/viewmodels',
    'apps/android/app/src/main/kotlin/app/generated/viewmodels',
    'apps/web/src/generated/viewmodels',
  ]) {
    const full = path.join(root, dir)
    if (existsSync(full) && readdirSync(full).length === 0) rmSync(full, { recursive: true })
  }
}

/** @param {string[]} files */
function failOutOfDate(files) {
  throw new CliError(
    `Generated files are out of date:\n${files.map((f) => `  ${f}`).join('\n')}\nRun \`make gen\`, and never edit generated files by hand.`,
  )
}
