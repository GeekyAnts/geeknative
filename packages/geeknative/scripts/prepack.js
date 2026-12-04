// Bundles the repo's template/ and SDK sources into the package before `npm pack` / `npm publish`,
// and removes the copy afterwards (`--clean`), so a checkout always uses template/ directly.
import { rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { copyTemplate } from '../src/lib/fsutil.js'
import { bundleRepoSdks } from '../src/lib/project.js'

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoDir = path.resolve(packageDir, '../..')
const bundled = path.join(packageDir, 'template')
const bundledSdks = path.join(packageDir, 'sdks')

rmSync(bundled, { recursive: true, force: true })
rmSync(bundledSdks, { recursive: true, force: true })
if (!process.argv.includes('--clean')) {
  // Keep `_gitignore` names: npm drops real .gitignore files, so `create` renames them on copy.
  copyTemplate(path.join(repoDir, 'template'), bundled, { keepGitignoreNames: true })
  bundleRepoSdks(repoDir, bundledSdks)
}
