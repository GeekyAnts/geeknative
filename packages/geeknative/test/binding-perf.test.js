import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/binding-perf')

test('the binding fixture keeps a 1000-product catalog off the template apps', () => {
  const result = spawnSync('cargo', ['test', '--quiet'], {
    cwd: fixture,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr || result.stdout)
})
