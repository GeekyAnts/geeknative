// @ts-check
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * @param {Record<string, string> | undefined} a
 * @param {Record<string, string> | undefined} b
 */
function sameDeps(a = {}, b = {}) {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  return keysA.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
}

/**
 * `npm ci` when package.json still matches the lockfile, otherwise `npm install`,
 * which updates the lock. create rewrites the geeknative dependency, so a new
 * project installs and keeps the locked versions of everything else.
 * @param {string} root
 * @returns {string[]}
 */
export function npmInstallArgs(root) {
  const install = ['install', '--no-audit', '--no-fund', '--loglevel=error']
  const lockFile = path.join(root, 'package-lock.json')
  if (!existsSync(lockFile)) return install
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'))
    const locked = lock.packages?.['']
    if (!locked) return install
    if (!sameDeps(locked.dependencies, pkg.dependencies)) return install
    if (!sameDeps(locked.devDependencies, pkg.devDependencies)) return install
    if (!sameDeps(locked.optionalDependencies, pkg.optionalDependencies)) return install
    if (JSON.stringify(locked.workspaces ?? null) !== JSON.stringify(pkg.workspaces ?? null)) return install
    for (const ws of Array.isArray(pkg.workspaces) ? pkg.workspaces : []) {
      const wsPkgPath = path.join(root, ws, 'package.json')
      if (!existsSync(wsPkgPath)) continue
      const wsPkg = JSON.parse(readFileSync(wsPkgPath, 'utf8'))
      const wsLocked = lock.packages?.[ws]
      if (!wsLocked) return install
      if (!sameDeps(wsLocked.dependencies, wsPkg.dependencies)) return install
      if (!sameDeps(wsLocked.devDependencies, wsPkg.devDependencies)) return install
      if (!sameDeps(wsLocked.optionalDependencies, wsPkg.optionalDependencies)) return install
    }
    return ['ci', '--no-audit', '--no-fund', '--loglevel=error']
  } catch {
    return install
  }
}
