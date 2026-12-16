// @ts-check
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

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
    if (locked.devDependencies?.geeknative !== pkg.devDependencies?.geeknative) return install
    if (JSON.stringify(locked.workspaces ?? null) !== JSON.stringify(pkg.workspaces ?? null)) return install
    return ['ci', '--no-audit', '--no-fund', '--loglevel=error']
  } catch {
    return install
  }
}
