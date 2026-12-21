import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from '../src/commands/build.js'
import { tempProject } from './helpers.js'

test('build rejects a target that is not an app', async () => {
  await assert.rejects(() => build(tempProject(), ['desktop']), /Unknown build "desktop"/)
})
