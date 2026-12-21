// @ts-check
import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from './exec.js'
import { copyTemplate, walk } from './fsutil.js'
import { CliError } from './log.js'

/** Root of the geeknative npm package. */
export const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** The repo's template/ folder, which exists only when running from a git checkout. */
const REPO_TEMPLATE_DIR = path.resolve(PACKAGE_DIR, '../../template')

/**
 * Tarball name `pin` writes for this checkout: version, commit, and `-dirty` when the tree has changes.
 * @param {string | null} [commit]
 * @param {boolean} [dirty]
 */
export function snapshotFileName(commit, dirty) {
  const repo = path.dirname(REPO_TEMPLATE_DIR)
  const at = commit === undefined ? capture('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo }) : commit
  const changed = dirty === undefined ? checkoutDirty(repo) : dirty
  return `geeknative-${packageVersion()}${at ? `-${at}${changed ? '-dirty' : ''}` : ''}.tgz`
}

/** @param {string} repo */
function checkoutDirty(repo) {
  return Boolean(capture('git', ['status', '--porcelain'], { cwd: repo }))
}

/** True when this CLI runs from a checkout of the geeknative repo rather than from npm. */
export function isLocalCheckout() {
  return !existsSync(path.join(PACKAGE_DIR, 'template')) && existsSync(REPO_TEMPLATE_DIR)
}

/**
 * Directories of capability packages (`geeknative.module.json`) this CLI can see.
 * A checkout sees `packages/` beside the CLI. A snapshot packed from a checkout
 * sees that checkout's `packages/` when the path is still on disk.
 * @returns {string[]}
 */
export function capabilityPackageRoots() {
  /** @type {string[]} */
  const roots = []
  const add = (dir) => {
    const resolved = path.resolve(dir)
    if (existsSync(resolved) && !roots.includes(resolved)) roots.push(resolved)
  }
  if (isLocalCheckout()) add(path.resolve(PACKAGE_DIR, '..'))
  const source = snapshotSource()
  if (source?.checkout) add(path.join(source.checkout, 'packages'))
  return roots
}

/** The project template: bundled in the npm package, or the repo's template/ in a checkout. */
export function templateDir() {
  const bundled = path.join(PACKAGE_DIR, 'template')
  if (existsSync(bundled)) return bundled
  if (existsSync(REPO_TEMPLATE_DIR)) return REPO_TEMPLATE_DIR
  throw new CliError('Could not find the geeknative template.')
}

/**
 * Packs this checkout's CLI and template into `destDir` as an npm tarball, named after the
 * version and the commit it was packed from (with "-dirty" for uncommitted changes), so a
 * project can depend on a fixed snapshot instead of whatever branch the checkout has open.
 * Packs from a staging copy: `npm pack` in the package itself would bundle template/ into it for
 * a moment, and any geeknative running from this checkout meanwhile would stop seeing a checkout.
 * @param {string} destDir
 * @returns {{ file: string, commit: string | null, branch: string | null, dirty: boolean }}
 */
export function packCheckout(destDir) {
  const repo = path.dirname(REPO_TEMPLATE_DIR)
  const commit = capture('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo })
  const branch = capture('git', ['branch', '--show-current'], { cwd: repo }) || null
  const dirty = checkoutDirty(repo)
  const file = snapshotFileName(commit, dirty)
  const key = packCacheKey(repo, commit, branch, dirty)
  const cacheDir = path.join(os.tmpdir(), `geeknative-pack-cache-${process.getuid?.() ?? 'user'}`)
  const cachedFile = path.join(cacheDir, `${key}.tgz`)

  mkdirSync(destDir, { recursive: true })
  if (existsSync(cachedFile)) {
    copyFileSync(cachedFile, path.join(destDir, file))
    return { file, commit, branch, dirty }
  }

  withPackCacheLock(cacheDir, key, () => {
    if (existsSync(cachedFile)) return
    const stage = mkdtempSync(path.join(os.tmpdir(), 'geeknative-pack-'))
    try {
      for (const part of ['bin', 'src', 'logic', 'package.json', 'LICENSE']) {
        if (existsSync(path.join(PACKAGE_DIR, part))) {
          cpSync(path.join(PACKAGE_DIR, part), path.join(stage, part), {
            recursive: true,
            // Cargo's build cache. The SDK source ships; the compiled artifacts do not.
            filter: (src) => !src.split(path.sep).includes('target'),
          })
        }
      }
      copyTemplate(REPO_TEMPLATE_DIR, path.join(stage, 'template'), { keepGitignoreNames: true })

      // Where the snapshot came from, so `pin` can find the checkout again and `doctor` can tell
      // when it has moved on.
      /** @type {SnapshotSource} */
      const source = { checkout: repo, branch, commit, dirty }
      writeFileSync(path.join(stage, SOURCE_FILE), `${JSON.stringify(source, null, 2)}\n`)
      const pkg = JSON.parse(readFileSync(path.join(stage, 'package.json'), 'utf8'))
      pkg.files = [...(pkg.files ?? []), SOURCE_FILE]
      writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)

      const packed = capture('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', stage], { cwd: stage })
      const tarball = packed?.split('\n').pop()
      if (!tarball) throw new CliError('Could not pack the local geeknative checkout with `npm pack`.')
      mkdirSync(cacheDir, { recursive: true })
      const tmpFile = path.join(cacheDir, `${key}.${process.pid}.tgz`)
      copyFileSync(path.join(stage, tarball), tmpFile)
      renameSync(tmpFile, cachedFile)
      prunePackCache(cacheDir)
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }
  })

  copyFileSync(cachedFile, path.join(destDir, file))
  return { file, commit, branch, dirty }
}

/**
 * Deterministic cache key over everything `packCheckout` bundles (`PACKAGE_DIR`, `REPO_TEMPLATE_DIR`,
 * and `source.json` metadata), using file sizes and sub-millisecond mtimes so uncommitted edits invalidate immediately.
 * @param {string} repo
 * @param {string | null} commit
 * @param {string | null} branch
 * @param {boolean} dirty
 */
function packCacheKey(repo, commit, branch, dirty) {
  const hash = createHash('sha256')
  hash.update(JSON.stringify({ repo, pkg: PACKAGE_DIR, version: packageVersion(), commit, branch, dirty })).update('\0')

  /** @param {string} base @param {string} full */
  const record = (base, full) => {
    const stat = statSync(full)
    hash.update(`${path.relative(base, full)}:${stat.size}:${stat.mtimeMs}\n`)
  }

  for (const part of ['package.json', 'LICENSE']) {
    const full = path.join(PACKAGE_DIR, part)
    if (existsSync(full)) record(PACKAGE_DIR, full)
  }
  for (const part of ['bin', 'src', 'logic']) {
    for (const full of walk(path.join(PACKAGE_DIR, part)).sort()) record(PACKAGE_DIR, full)
  }
  for (const full of walk(REPO_TEMPLATE_DIR).sort()) {
    const relPath = path.relative(REPO_TEMPLATE_DIR, full)
    if (relPath.startsWith(`.geeknative${path.sep}logs${path.sep}`)) continue
    record(REPO_TEMPLATE_DIR, full)
  }
  const tplLock = path.join(REPO_TEMPLATE_DIR, 'package-lock.json')
  if (existsSync(tplLock)) record(REPO_TEMPLATE_DIR, tplLock)

  return hash.digest('hex').slice(0, 24)
}

/**
 * @param {string} cacheDir
 * @param {string} key
 * @param {() => void} fn
 */
function withPackCacheLock(cacheDir, key, fn) {
  mkdirSync(cacheDir, { recursive: true })
  const lockFile = path.join(cacheDir, `${key}.lock`)
  const deadline = Date.now() + 5 * 60 * 1000
  for (;;) {
    try {
      const fd = openSync(lockFile, 'wx')
      writeSync(fd, String(process.pid))
      closeSync(fd)
      break
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error
      try {
        const pid = Number(readFileSync(lockFile, 'utf8'))
        if (!pid) rmSync(lockFile, { force: true })
        else {
          try {
            process.kill(pid, 0)
          } catch (killErr) {
            if (/** @type {NodeJS.ErrnoException} */ (killErr).code === 'ESRCH') rmSync(lockFile, { force: true })
          }
        }
      } catch {
        // Released concurrently.
      }
      if (Date.now() > deadline) throw new CliError('Timed out waiting for another `npm pack` of this checkout.')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
  try {
    fn()
  } finally {
    rmSync(lockFile, { force: true })
  }
}

/** Keeps the 8 most recent cached tarballs so temp storage stays bounded. @param {string} cacheDir */
function prunePackCache(cacheDir) {
  try {
    const entries = readdirSync(cacheDir)
      .filter((name) => name.endsWith('.tgz') && !name.includes(`.${process.pid}.`))
      .map((name) => {
        const full = path.join(cacheDir, name)
        return { full, mtimeMs: statSync(full).mtimeMs }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
    for (const stale of entries.slice(8)) rmSync(stale.full, { force: true })
  } catch {
    // Best-effort cleanup across parallel test workers.
  }
}

/**
 * @typedef {{ checkout: string, branch: string | null, commit: string | null, dirty: boolean }} SnapshotSource
 */

const SOURCE_FILE = 'source.json'

/** Where this CLI's snapshot was packed from, or null when it isn't a snapshot. @returns {SnapshotSource | null} */
export function snapshotSource() {
  const file = path.join(PACKAGE_DIR, SOURCE_FILE)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

export function packageVersion() {
  return JSON.parse(readFileSync(path.join(PACKAGE_DIR, 'package.json'), 'utf8')).version
}

/** Walks up from `start` to the project root: the folder that contains contracts/app.json. */
export function findProjectRoot(start = process.cwd()) {
  let dir = path.resolve(start)
  for (;;) {
    if (existsSync(path.join(dir, 'contracts', 'app.json'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) {
      throw new CliError(
        'Not inside a geeknative project (no contracts/app.json found). Run this from your project folder.',
      )
    }
    dir = parent
  }
}

/**
 * Path relative to the project root, with forward slashes.
 * @param {string} root
 * @param {string} file
 */
export function rel(root, file) {
  return path.relative(root, file).split(path.sep).join('/')
}
