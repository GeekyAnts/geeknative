import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { check } from '../src/commands/check.js'
import { editJson, tempProject } from './helpers.js'

test('check rejects a platform the project does not include', async () => {
  const dir = tempProject()
  editJson(path.join(dir, 'contracts', 'app.json'), (app) => {
    app.platforms = ['web']
  })
  await assert.rejects(check(dir, ['ios']), /ios is not in this project/)
})
