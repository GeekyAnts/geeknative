// @ts-check
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { copyTemplate } from '../src/lib/fsutil.js'
import { npmInstallArgs } from '../src/lib/npm.js'
import { tempDir } from './helpers.js'

test('npm ci only when the lock still matches package.json', () => {
  const root = tempDir()
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    devDependencies: { geeknative: 'file:../packages/geeknative' },
    workspaces: ['apps/web'],
  }))
  assert.deepEqual(npmInstallArgs(root)[0], 'install')

  writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({
    packages: {
      '': {
        devDependencies: { geeknative: 'file:../packages/geeknative' },
        workspaces: ['apps/web'],
      },
    },
  }))
  assert.equal(npmInstallArgs(root)[0], 'ci')

  writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    devDependencies: { geeknative: 'file:.geeknative/geeknative.tgz' },
    workspaces: ['apps/web'],
  }))
  assert.equal(npmInstallArgs(root)[0], 'install')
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
