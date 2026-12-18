// @ts-check
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { capture, runInherit } from '../lib/exec.js'
import { CliError, log } from '../lib/log.js'
import { extractBlock, hashContent, managedContents, readLock, replaceBlock, writeLock } from '../lib/managed.js'
import { MIGRATIONS, pending } from '../migrations/registry.js'
import { isLocalCheckout, packageVersion, snapshotFileName, templateDir } from '../lib/project.js'
import { readApp } from '../codegen/app.js'
import { geeknativeSource } from './doctor.js'
import { gen } from './gen.js'
import { pin } from './pin.js'
import { rewriteProjectDocs, rewriteRootDoc } from './create.js'

/**
 * @typedef {'skip' | 'add' | 'replace' | 'remove' | 'keep' | 'merge'} Action
 * @typedef {{ kind: 'file' | 'block', path: string, action: Action, current: Buffer | string | null, incoming: Buffer | string | null }} Step
 */

/**
 * Updates framework-owned files to the running CLI's template, using `.geeknative/lock.json`
 * to replace untouched files and three-way merge locally edited ones.
 *
 * @param {string} root
 * @param {{
 *   incoming?: string,
 *   previous?: string,
 *   dryRun?: boolean,
 *   force?: boolean,
 *   install?: boolean,
 *   pin?: boolean,
 *   gen?: boolean,
 *   migrationsList?: import('../migrations/registry.js').Migration[],
 * }} [options]
 *   `incoming` / `previous` are template roots (tests pass fixtures). `pin` and `gen` default on.
 *   `migrationsList` is for tests; production uses the empty registry.
 */
export async function upgrade(
  root,
  {
    incoming = templateDir(),
    previous,
    dryRun = false,
    force = false,
    install = true,
    pin: doPin = true,
    gen: doGen = true,
    migrationsList = MIGRATIONS,
  } = {},
) {
  const lock = readLock(root)
  if (!lock) {
    throw new CliError(
      'No .geeknative/lock.json. This folder was not created by geeknative (or the lockfile was deleted).',
    )
  }

  /** @param {{ changed: string[], conflicts: string[] }} result */
  const finish = (result) => {
    announcePendingMigrations(root, migrationsList)
    return result
  }

  const version = packageVersion()
  const kept = (/** @type {string} */ file) => keepForProject(root, file)
  const next = filterContents(contentsForProject(root, incoming), kept)
  const current = filterContents(managedContents(root), kept)
  const steps = [
    ...planKind('file', filterRecord(lock.files ?? {}, kept), current.files, next.files),
    ...planKind('block', filterRecord(lock.blocks ?? {}, kept), current.blocks, next.blocks),
  ]
  const resolved = new Set(steps.filter((step) => existsSync(incomingSibling(root, step.path))).map((step) => step.path))
  const work = steps.filter((step) => step.action !== 'skip')

  if (!work.length) {
    if (!dryRun) clearIncomingSiblings(root, resolved)
    if (!dryRun && lock.geeknative !== version) {
      writeLock(root, version, incoming)
      pruneLockPlatforms(root)
      rewriteProjectDocs(root)
      await bumpDependency(root, { install, pin: doPin })
      log.ok('upgrade', `already at ${version}`)
      return finish({ changed: [], conflicts: [] })
    }
    // CLI-only changes (same version, same framework files) still need a new snapshot,
    // or the project keeps running the previous tarball.
    const pinned = !dryRun && doPin ? await pinStaleSnapshot(root, { install }) : false
    log.ok('upgrade', pinned ? `files already at ${version}; CLI snapshot updated` : `already at ${version}`)
    return finish({ changed: [], conflicts: [] })
  }

  log.step('upgrade', `${lock.geeknative ?? 'unknown'} → ${version}`)

  let previousRoot = previous ?? null
  /** @type {string | null} */
  let cleanup = null
  const needsMerge = !force && work.some((step) => step.action === 'merge' && !resolved.has(step.path))
  if (needsMerge && !previousRoot) {
    const found = findPreviousTemplate(root, lock.geeknative)
    previousRoot = found.template
    cleanup = found.cleanup
    if (!previousRoot && lock.geeknative) {
      log.step('upgrade', `fetching geeknative@${lock.geeknative} for a three-way merge…`)
      const packed = packFromRegistry(lock.geeknative)
      if (packed) {
        previousRoot = packed.template
        cleanup = packed.cleanup
      }
    }
  }

  try {
    const base = previousRoot ? contentsForProject(root, previousRoot) : { files: {}, blocks: {} }
    /** @type {string[]} */
    const changed = []
    /** @type {string[]} */
    const conflicts = []

    for (const step of work) {
      const label = step.kind === 'block' ? `${step.path} (block)` : step.path
      if (!force && resolved.has(step.path)) {
        log.ok('upgrade', dryRun ? `would keep resolved ${label}` : `kept resolved ${label}`)
        continue
      }
      if (step.action === 'keep') {
        log.warn('upgrade', `kept local ${label}`)
        continue
      }

      if (step.action === 'merge') {
        const ancestor = step.kind === 'block' ? base.blocks[step.path] : base.files[step.path]
        if (force) {
          applyStep(root, step, step.incoming, dryRun)
          log.ok('upgrade', dryRun ? `would replace ${label}` : `replaced ${label}`)
          changed.push(step.path)
          continue
        }
        if (ancestor == null) {
          if (!dryRun) writeIncomingSibling(root, step)
          log.fail('upgrade', `conflict in ${label} (no previous template to merge against)`)
          conflicts.push(step.path)
          continue
        }
        const merged = merge3(step.current, ancestor, step.incoming)
        if (merged.conflict) {
          if (!dryRun) writeIncomingSibling(root, step)
          log.fail('upgrade', `conflict in ${label}`)
          conflicts.push(step.path)
          continue
        }
        applyStep(root, step, step.kind === 'file' ? Buffer.from(merged.text) : merged.text, dryRun)
        log.ok('upgrade', dryRun ? `would merge ${label}` : `merged ${label}`)
        changed.push(step.path)
        continue
      }

      if (step.action === 'remove') {
        if (!dryRun) applyRemove(root, step)
        log.ok('upgrade', dryRun ? `would remove ${label}` : `removed ${label}`)
        changed.push(step.path)
        continue
      }

      applyStep(root, step, step.incoming, dryRun)
      const verb = step.action === 'add' ? 'added' : 'replaced'
      log.ok('upgrade', dryRun ? `would ${step.action} ${label}` : `${verb} ${label}`)
      changed.push(step.path)
    }

    if (dryRun || conflicts.length) {
      if (conflicts.length && !dryRun) {
        log.detail('Incoming copies are next to the files as *.geeknative-new. Fix them, then run upgrade again.')
      }
      return finish({ changed, conflicts })
    }

    clearIncomingSiblings(root, resolved)
    writeLock(root, version, incoming)
    pruneLockPlatforms(root)
    rewriteProjectDocs(root)
    log.ok('lock', `geeknative ${version}`)
    await bumpDependency(root, { install, pin: doPin })
    if (doGen) gen(root, { quiet: true })
    log.ok('upgrade', `${lock.geeknative} → ${version}`)
    return finish({ changed, conflicts })
  } finally {
    if (cleanup) rmSync(cleanup, { recursive: true, force: true })
  }
}

/**
 * Upgrade never runs migrations; it only points at `geeknative migrate` when any are waiting.
 * @param {string} root
 * @param {import('../migrations/registry.js').Migration[]} list
 */
function announcePendingMigrations(root, list) {
  const waiting = pending(readLock(root), packageVersion(), list)
  if (!waiting.length) return
  log.warn(
    'migrate',
    `${waiting.length} migration(s) waiting. Run geeknative migrate (or --dry-run first). Framework files only were updated.`,
  )
}

/**
 * The platform a managed path belongs to, or null for shared framework files.
 * @param {string} file
 */
function platformOfManaged(file) {
  return file.match(/^apps\/(ios|android|web)\//)?.[1]
    ?? file.match(/^\.claude\/agents\/(ios|android|web)-engineer\.md$/)?.[1]
    ?? null
}

/**
 * Incoming framework bytes, with the root AGENTS.md block rewritten the way create installs it.
 * A native project, or one that omits an app, does not match the shared three-app template literally.
 * @param {string} projectRoot
 * @param {string} templateRoot
 */
function contentsForProject(projectRoot, templateRoot) {
  const contents = managedContents(templateRoot)
  /** @type {import('../codegen/app.js').AppIdentity | null} */
  let app = null
  try {
    app = readApp(projectRoot)
  } catch {
    return contents
  }
  const agentsFile = path.join(templateRoot, 'AGENTS.md')
  if (!existsSync(agentsFile)) return contents
  const rewritten = rewriteRootDoc('AGENTS.md', readFileSync(agentsFile, 'utf8'), app.platforms, app.logic)
  const block = extractBlock(rewritten)
  if (block) contents.blocks['AGENTS.md'] = block
  return contents
}

/** @param {string} root @param {string} file */
function keepForProject(root, file) {
  const platform = platformOfManaged(file)
  if (!platform) return true
  try {
    return readApp(root).platforms.includes(/** @type {import('../codegen/app.js').PlatformId} */ (platform))
  } catch {
    return true
  }
}

/**
 * @param {{ files: Record<string, Buffer>, blocks: Record<string, string> }} contents
 * @param {(file: string) => boolean} keep
 */
function filterContents(contents, keep) {
  return { files: filterRecord(contents.files, keep), blocks: filterRecord(contents.blocks, keep) }
}

/**
 * @template T
 * @param {Record<string, T>} record
 * @param {(file: string) => boolean} keep
 * @returns {Record<string, T>}
 */
function filterRecord(record, keep) {
  return Object.fromEntries(Object.entries(record).filter(([file]) => keep(file)))
}

/** Drops lock hashes for apps this project does not maintain, so a later upgrade does not add them. @param {string} root */
function pruneLockPlatforms(root) {
  const lock = readLock(root)
  if (!lock) return
  lock.files = filterRecord(lock.files ?? {}, (file) => keepForProject(root, file))
  lock.blocks = filterRecord(lock.blocks ?? {}, (file) => keepForProject(root, file))
  writeFileSync(path.join(root, '.geeknative', 'lock.json'), `${JSON.stringify(lock, null, 2)}\n`)
}

/**
 * @param {'file' | 'block'} kind
 * @param {Record<string, string>} lockHashes
 * @param {Record<string, Buffer | string>} current
 * @param {Record<string, Buffer | string>} incoming
 * @returns {Step[]}
 */
function planKind(kind, lockHashes, current, incoming) {
  const names = [...new Set([...Object.keys(lockHashes), ...Object.keys(current), ...Object.keys(incoming)])].sort()
  return names.map((name) => ({
    kind,
    path: name,
    action: decide(lockHashes[name], current[name], incoming[name]),
    current: current[name] ?? null,
    incoming: incoming[name] ?? null,
  }))
}

/**
 * @param {string | undefined} lockHash
 * @param {Buffer | string | undefined} current
 * @param {Buffer | string | undefined} incoming
 * @returns {Action}
 */
export function decide(lockHash, current, incoming) {
  const currentHash = current == null ? null : hashContent(current)
  const incomingHash = incoming == null ? null : hashContent(incoming)
  if (incomingHash === currentHash) return 'skip'
  if (incoming == null) return currentHash === lockHash ? 'remove' : 'keep'
  if (current == null) return 'add'
  if (currentHash === lockHash) return 'replace'
  if (incomingHash === lockHash) return 'keep'
  return 'merge'
}

/** @param {Buffer | string | null | undefined} value */
const asText = (value) => (value == null ? '' : typeof value === 'string' ? value : value.toString('utf8'))

/**
 * @param {Buffer | string | null} ours
 * @param {Buffer | string | null | undefined} base
 * @param {Buffer | string | null} theirs
 */
function merge3(ours, base, theirs) {
  if (!capture('git', ['--version'])) return { text: asText(ours), conflict: true }
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-merge-'))
  try {
    const oursFile = path.join(dir, 'ours')
    const baseFile = path.join(dir, 'base')
    const theirsFile = path.join(dir, 'theirs')
    writeFileSync(oursFile, ours ?? '')
    writeFileSync(baseFile, base ?? '')
    writeFileSync(theirsFile, theirs ?? '')
    const result = spawnSync('git', ['merge-file', '-p', oursFile, baseFile, theirsFile], { encoding: 'utf8' })
    if (result.error) return { text: asText(ours), conflict: true }
    return { text: result.stdout ?? '', conflict: (result.status ?? 1) !== 0 }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** @param {string} root @param {Step} step @param {Buffer | string | null} content @param {boolean} dryRun */
function applyStep(root, step, content, dryRun) {
  if (dryRun || content == null) return
  const full = path.join(root, step.path)
  mkdirSync(path.dirname(full), { recursive: true })
  if (step.kind === 'block') {
    const existing = existsSync(full) ? readFileSync(full, 'utf8') : ''
    writeFileSync(full, replaceBlock(existing, asText(content)))
    return
  }
  writeFileSync(full, content)
}

/** @param {string} root @param {Step} step */
function applyRemove(root, step) {
  const full = path.join(root, step.path)
  if (step.kind === 'block') {
    if (!existsSync(full)) return
    writeFileSync(full, replaceBlock(readFileSync(full, 'utf8'), ''))
    return
  }
  if (existsSync(full)) rmSync(full)
}

/** @param {string} root @param {string} relPath */
function incomingSibling(root, relPath) {
  return path.join(root, `${relPath}.geeknative-new`)
}

/** @param {string} root @param {Iterable<string>} paths */
function clearIncomingSiblings(root, paths) {
  for (const relPath of paths) rmSync(incomingSibling(root, relPath), { force: true })
}

/** @param {string} root @param {Step} step */
function writeIncomingSibling(root, step) {
  if (step.incoming == null) return
  const dest = incomingSibling(root, step.path)
  mkdirSync(path.dirname(dest), { recursive: true })
  if (step.kind === 'block') {
    const full = path.join(root, step.path)
    const existing = existsSync(full) ? readFileSync(full, 'utf8') : ''
    writeFileSync(dest, replaceBlock(existing, asText(step.incoming)))
    return
  }
  writeFileSync(dest, step.incoming)
}

/**
 * @param {string} root
 * @param {string | undefined} lockVersion
 * @returns {{ template: string | null, cleanup: string | null }}
 */
function findPreviousTemplate(root, lockVersion) {
  const pkgFile = path.join(root, 'package.json')
  if (existsSync(pkgFile)) {
    const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
    const source = geeknativeSource(pkg.devDependencies?.geeknative, root)
    if (source.kind === 'snapshot' && source.target && existsSync(source.target)) {
      const unpacked = unpackTarballTemplate(source.target)
      if (unpacked) return unpacked
    }
    if (source.kind === 'linked' && source.target) {
      const bundled = path.join(source.target, 'template')
      if (existsSync(bundled)) return { template: bundled, cleanup: null }
      const repoTemplate = path.resolve(source.target, '../../template')
      if (existsSync(repoTemplate)) return { template: repoTemplate, cleanup: null }
    }
  }
  const installed = path.join(root, 'node_modules', 'geeknative')
  const installedTemplate = path.join(installed, 'template')
  const installedPkg = path.join(installed, 'package.json')
  if (existsSync(installedTemplate) && existsSync(installedPkg) && lockVersion) {
    try {
      if (JSON.parse(readFileSync(installedPkg, 'utf8')).version === lockVersion) {
        return { template: installedTemplate, cleanup: null }
      }
    } catch {
      // ignore a broken install and try the registry
    }
  }
  return { template: null, cleanup: null }
}

/** @param {string} tgz */
function unpackTarballTemplate(tgz) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-base-'))
  const result = spawnSync('tar', ['-xzf', tgz, '-C', dir])
  if (result.status !== 0) {
    rmSync(dir, { recursive: true, force: true })
    return null
  }
  const nested = path.join(dir, 'package', 'template')
  if (existsSync(nested)) return { template: nested, cleanup: dir }
  rmSync(dir, { recursive: true, force: true })
  return null
}

/** @param {string} version */
function packFromRegistry(version) {
  const dest = mkdtempSync(path.join(os.tmpdir(), 'geeknative-pack-'))
  const packed = capture('npm', ['pack', `geeknative@${version}`, '--ignore-scripts', '--silent', '--pack-destination', dest])
  const name = packed?.split('\n').pop()
  if (!name) {
    rmSync(dest, { recursive: true, force: true })
    return null
  }
  const unpacked = unpackTarballTemplate(path.join(dest, name))
  rmSync(dest, { recursive: true, force: true })
  return unpacked
}

/**
 * Packs this checkout again when the project is pinned to an older snapshot of it.
 * @param {string} root
 * @param {{ install: boolean }} options
 * @returns {Promise<boolean>}
 */
async function pinStaleSnapshot(root, { install }) {
  if (!isLocalCheckout()) return false
  const pkgFile = path.join(root, 'package.json')
  if (!existsSync(pkgFile)) return false
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  const spec = pkg.devDependencies?.geeknative
  if (geeknativeSource(spec, root).kind !== 'snapshot') return false
  if (spec === `file:.geeknative/${snapshotFileName()}`) return false
  await pin(root, { install })
  return true
}

/** @param {string} root @param {{ install: boolean, pin: boolean }} options */
async function bumpDependency(root, { install, pin: doPin }) {
  const pkgFile = path.join(root, 'package.json')
  if (!existsSync(pkgFile)) return
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  const spec = pkg.devDependencies?.geeknative
  const source = geeknativeSource(spec, root)
  if (source.kind === 'snapshot' || source.kind === 'linked') {
    if (doPin && isLocalCheckout()) await pin(root, { install })
    return
  }
  const next = `^${packageVersion()}`
  if (spec === next) return
  pkg.devDependencies = { ...pkg.devDependencies, geeknative: next }
  writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)
  log.ok('geeknative', next)
  if (!install) return
  log.step('install', 'npm install…')
  if ((await runInherit('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: root })) !== 0) {
    throw new CliError('npm install failed after upgrading; run it again.')
  }
}
