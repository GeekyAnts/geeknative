// @ts-check
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { copyTemplate } from '../src/lib/fsutil.js'
import { npmInstallArgs } from '../src/lib/npm.js'
import { tempDir } from './helpers.js'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

test('npm ci only when the lock still matches package.json', () => {
  const root = tempDir()
  mkdirSync(path.join(root, 'apps/web'), { recursive: true })
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    devDependencies: { geeknative: 'file:../packages/geeknative' },
    workspaces: ['apps/web'],
  }))
  writeFileSync(path.join(root, 'apps/web/package.json'), JSON.stringify({
    dependencies: { react: '^19.2.0' },
  }))
  assert.deepEqual(npmInstallArgs(root)[0], 'install')

  writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({
    packages: {
      '': {
        devDependencies: { geeknative: 'file:../packages/geeknative' },
        workspaces: ['apps/web'],
      },
      'apps/web': {
        dependencies: { react: '^19.2.0' },
      },
    },
  }))
  assert.equal(npmInstallArgs(root)[0], 'ci')

  writeFileSync(path.join(root, 'apps/web/package.json'), JSON.stringify({
    dependencies: { firebase: '^13.4.0', react: '^19.2.0' },
  }))
  assert.equal(npmInstallArgs(root)[0], 'install')

  writeFileSync(path.join(root, 'apps/web/package.json'), JSON.stringify({
    dependencies: { react: '^19.2.0' },
  }))
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    devDependencies: { geeknative: 'file:.geeknative/geeknative.tgz' },
    workspaces: ['apps/web'],
  }))
  assert.equal(npmInstallArgs(root)[0], 'install')
})

test('template package-lock.json stays in sync with template manifests', () => {
  const templateDir = path.join(REPO_ROOT, 'template')
  assert.equal(npmInstallArgs(templateDir)[0], 'ci')

  const lock = JSON.parse(readFileSync(path.join(templateDir, 'package-lock.json'), 'utf8'))
  const rootPkg = JSON.parse(readFileSync(path.join(templateDir, 'package.json'), 'utf8'))
  const webPkg = JSON.parse(readFileSync(path.join(templateDir, 'apps/web/package.json'), 'utf8'))

  for (const name of [
    ...Object.keys(rootPkg.dependencies ?? {}),
    ...Object.keys(rootPkg.devDependencies ?? {}),
  ]) {
    assert.ok(lock.packages[`node_modules/${name}`], `missing node_modules/${name} in template/package-lock.json`)
  }
  for (const name of [
    ...Object.keys(webPkg.dependencies ?? {}),
    ...Object.keys(webPkg.devDependencies ?? {}),
  ]) {
    assert.ok(
      lock.packages[`node_modules/${name}`] || lock.packages[`apps/web/node_modules/${name}`],
      `missing ${name} in template/package-lock.json`,
    )
  }
})

test('copyTemplate keeps the root package-lock', () => {
  const from = tempDir()
  const to = path.join(tempDir(), 'app')
  mkdirSync(from, { recursive: true })
  writeFileSync(path.join(from, 'package.json'), '{}\n')
  writeFileSync(path.join(from, 'package-lock.json'), '{"lockfileVersion":3}\n')
  copyTemplate(from, to)
  assert.equal(readFileSync(path.join(to, 'package-lock.json'), 'utf8'), '{"lockfileVersion":3}\n')
})
