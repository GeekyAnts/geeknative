import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { main } from '../src/cli.js'
import { readJson, tempDir } from './helpers.js'

test('create with flags skips the prompts and does not wait', async () => {
  const dir = path.join(tempDir(), 'flagged')
  await main(['create', dir, '--platforms', 'web', '--logic', 'native', '--no-install', '--no-git'])
  const app = readJson(path.join(dir, 'contracts', 'app.json'))
  assert.deepEqual(app.platforms, ['web'])
  assert.equal(app.logic, 'native')
  assert.ok(existsSync(path.join(dir, 'apps', 'web')))
  assert.ok(!existsSync(path.join(dir, 'apps', 'ios')))
  assert.ok(!existsSync(path.join(dir, 'logic', 'Cargo.toml')))
})
