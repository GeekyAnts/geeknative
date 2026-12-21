import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { check, runPlatformChecks } from '../src/commands/check.js'
import { editJson, tempProject } from './helpers.js'

test('check rejects a platform the project does not include', async () => {
  const dir = tempProject()
  editJson(path.join(dir, 'contracts', 'app.json'), (app) => {
    app.platforms = ['web']
  })
  await assert.rejects(check(dir, ['ios']), /ios is not in this project/)
})

test('runPlatformChecks starts every platform before the first finishes', async () => {
  /** @type {Record<string, (value: { ok: boolean, summary: string, details: string[], log: string }) => void>} */
  const release = {}
  /** @type {string[]} */
  const started = []
  const pending = runPlatformChecks(['ios', 'android', 'web'], (platform) => {
    started.push(platform)
    return new Promise((resolve) => {
      release[platform] = resolve
    })
  })
  assert.deepEqual(started, ['ios', 'android', 'web'])

  release.android({ ok: false, summary: 'android failed', details: ['e: boom'], log: 'android.log' })
  release.web({ ok: true, summary: 'web passed', details: [], log: 'web.log' })
  release.ios({ ok: true, summary: 'ios passed', details: [], log: 'ios.log' })

  const outcomes = await pending
  assert.deepEqual(
    outcomes.map((outcome) => outcome.platform),
    ['ios', 'android', 'web'],
  )
  assert.equal(outcomes[0].result.ok, true)
  assert.equal(outcomes[1].result.ok, false)
  assert.equal(outcomes[2].result.summary, 'web passed')
  assert.equal(typeof outcomes[0].seconds, 'number')
})
