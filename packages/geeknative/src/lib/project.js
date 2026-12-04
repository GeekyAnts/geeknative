// @ts-check
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from './exec.js'
import { copyTemplate } from './fsutil.js'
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

/** The project template: bundled in the npm package, or the repo's template/ in a checkout. */
export function templateDir() {
  const bundled = path.join(PACKAGE_DIR, 'template')
  if (existsSync(bundled)) return bundled
  if (existsSync(REPO_TEMPLATE_DIR)) return REPO_TEMPLATE_DIR
  throw new CliError('Could not find the geeknative template.')
}

/**
 * Source directories (Rust crate + Web/iOS/Android host plugins) for an optional capability SDK.
 * @param {string} id
 * @returns {{ rust: string, web: string, ios: string, android: string }}
 */
export function sdkDirs(id) {
  const bundled = path.join(PACKAGE_DIR, 'sdks', id)
  if (existsSync(bundled)) {
    const core = path.join(bundled, 'core')
    return {
      rust: existsSync(core) ? core : bundled,
      web: path.join(bundled, 'web'),
      ios: path.join(bundled, 'ios'),
      android: path.join(bundled, 'android'),
    }
  }
  const repoRoot = path.resolve(PACKAGE_DIR, `../../geeknative-${id}`)
  if (existsSync(repoRoot)) {
    return {
      rust: path.join(repoRoot, 'core'),
      web: path.join(repoRoot, 'web', 'src'),
      ios: path.join(repoRoot, 'ios', 'Sources', 'GeekNativeLocation'),
      android: path.join(repoRoot, 'android', 'geeknative-location', 'src', 'main', 'kotlin', 'com', 'geeknative', 'location'),
    }
  }
  throw new CliError(`Could not find sources for SDK "${id}".`)
}

/**
 * Rust source crate for an optional capability SDK (e.g. `location`).
 * @param {string} id
 */
export function sdkCrateDir(id) {
  return sdkDirs(id).rust
}

/**
 * Copies optional capability SDK sources (Rust + Web/iOS/Android host plugins) from `repo` into `destSdksDir`.
 * @param {string} repo
 * @param {string} destSdksDir
 */
export function bundleRepoSdks(repo, destSdksDir) {
  const locationRoot = path.join(repo, 'geeknative-location')
  if (!existsSync(locationRoot)) return
  const out = path.join(destSdksDir, 'location')
  const pairs = [
    [path.join(locationRoot, 'core'), path.join(out, 'core')],
    [path.join(locationRoot, 'web', 'src'), path.join(out, 'web')],
    [path.join(locationRoot, 'ios', 'Sources', 'GeekNativeLocation'), path.join(out, 'ios')],
    [
      path.join(locationRoot, 'android', 'geeknative-location', 'src', 'main', 'kotlin', 'com', 'geeknative', 'location'),
      path.join(out, 'android'),
    ],
  ]
  for (const [srcDir, destDir] of pairs) {
    if (!existsSync(srcDir)) continue
    cpSync(srcDir, destDir, {
      recursive: true,
      filter: (src) => !src.split(path.sep).includes('target') && path.basename(src) !== 'Cargo.lock',
    })
  }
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
    bundleRepoSdks(repo, path.join(stage, 'sdks'))

    const commit = capture('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo })
    const branch = capture('git', ['branch', '--show-current'], { cwd: repo }) || null
    const dirty = checkoutDirty(repo)
    // Where the snapshot came from, so `pin` can find the checkout again and `doctor` can tell
    // when it has moved on.
    /** @type {SnapshotSource} */
    const source = { checkout: repo, branch, commit, dirty }
    writeFileSync(path.join(stage, SOURCE_FILE), `${JSON.stringify(source, null, 2)}\n`)
    const pkg = JSON.parse(readFileSync(path.join(stage, 'package.json'), 'utf8'))
    pkg.files = [...(pkg.files ?? []), SOURCE_FILE]
    writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)

    const packed = capture('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', destDir], { cwd: stage })
    const tarball = packed?.split('\n').pop()
    if (!tarball) throw new CliError('Could not pack the local geeknative checkout with `npm pack`.')
    const file = snapshotFileName(commit, dirty)
    renameSync(path.join(destDir, tarball), path.join(destDir, file))
    return { file, commit, branch, dirty }
  } finally {
    rmSync(stage, { recursive: true, force: true })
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
