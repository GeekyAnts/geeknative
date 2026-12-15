import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { add } from '../src/commands/add.js'
import { create } from '../src/commands/create.js'
import { gen } from '../src/commands/gen.js'
import { extractBlock, hashContent, readLock } from '../src/lib/managed.js'
import { readJson, tempDir } from './helpers.js'

test('add copies an app that create left out', () => {
  const dir = path.join(tempDir(), 'web-only')
  return create(dir, { platforms: ['web'], install: false, git: false }).then(async () => {
    writeFileSync(path.join(dir, 'spec', 'features', 'notes.md'), `---
id: notes
title: Notes
status:
  web: done
---

# Notes
`)
    const agents = path.join(dir, 'AGENTS.md')
    writeFileSync(agents, readFileSync(agents, 'utf8').replace(
      '<!-- Your own rules go here. They override the defaults above, and geeknative upgrades never touch them. -->',
      '<!-- Your own rules go here. They override the defaults above, and geeknative upgrades never touch them. -->\nKeep this rule.\n',
    ))

    add(dir, ['ios'])

    assert.ok(existsSync(path.join(dir, 'apps', 'ios')))
    assert.ok(existsSync(path.join(dir, '.claude', 'agents', 'ios-engineer.md')))
    assert.ok(!existsSync(path.join(dir, 'apps', 'android')))
    const settings = readJson(path.join(dir, '.claude', 'settings.json'))
    const matchers = settings.hooks.SubagentStart.map((/** @type {{ matcher: string }} */ hook) => hook.matcher)
    assert.deepEqual(matchers, ['ios-engineer', 'web-engineer'])
    assert.deepEqual(readJson(path.join(dir, 'contracts', 'app.json')).platforms, ['ios', 'web'])

    const home = readFileSync(path.join(dir, 'spec', 'features', 'home.md'), 'utf8')
    assert.match(home, /status:\n  ios: done\n  web: done\n/)
    const notes = readFileSync(path.join(dir, 'spec', 'features', 'notes.md'), 'utf8')
    assert.match(notes, /status:\n  ios: planned\n  web: done\n/)
    assert.match(readFileSync(path.join(dir, 'spec', 'parity.md'), 'utf8'), /\| Feature \| iOS \| Web \|/)
    assert.match(readFileSync(path.join(dir, 'spec', 'decisions.md'), 'utf8'), /Added \*\*iOS\*\*\. Now maintaining \*\*iOS and web\*\*\./)
    assert.match(readFileSync(path.join(dir, 'README.md'), 'utf8'), /Native iOS and web apps/)
    assert.match(readFileSync(path.join(dir, 'README.md'), 'utf8'), /checks Xcode and Node/)
    assert.match(readFileSync(path.join(dir, 'PRODUCT.md'), 'utf8'), /\| iOS \| SwiftUI \|/)
    assert.doesNotMatch(readFileSync(path.join(dir, 'PRODUCT.md'), 'utf8'), /\| Android \|/)
    const restored = readFileSync(agents, 'utf8')
    assert.match(restored, /iOS \(SwiftUI\) and web \(React \+ TanStack Start\)/)
    assert.match(restored, /Keep this rule\./)
    assert.doesNotMatch(restored, /make check-android/)

    const lock = readLock(dir)
    const agent = readFileSync(path.join(dir, '.claude', 'agents', 'ios-engineer.md'))
    assert.equal(lock?.files['.claude/agents/ios-engineer.md'], hashContent(agent))
    assert.equal(lock?.blocks['apps/ios/AGENTS.md'], hashContent(extractBlock(readFileSync(path.join(dir, 'apps', 'ios', 'AGENTS.md'), 'utf8')) ?? ''))
    assert.equal(lock?.blocks['AGENTS.md'], hashContent(extractBlock(restored) ?? ''))
    assert.equal(lock?.files['.claude/agents/android-engineer.md'], undefined)
    assert.doesNotThrow(() => gen(dir, { check: true, quiet: true }))
  })
})

test('add leaves a root doc that was edited after create', async () => {
  const dir = path.join(tempDir(), 'edited')
  await create(dir, { platforms: ['web'], install: false, git: false })
  const readme = path.join(dir, 'README.md')
  writeFileSync(readme, `${readFileSync(readme, 'utf8')}\nEdited after create.\n`)
  add(dir, ['ios'])
  assert.match(readFileSync(readme, 'utf8'), /Edited after create\./)
  assert.doesNotMatch(readFileSync(readme, 'utf8'), /Native iOS and web apps/)
  assert.ok(existsSync(path.join(dir, 'apps', 'ios')))
})

test('add links packages already installed into the new app', async () => {
  const dir = path.join(tempDir(), 'web-only')
  await create(dir, { platforms: ['web'], install: false, git: false })
  const manifest = JSON.parse(readFileSync(path.join(
    path.dirname(new URL(import.meta.url).pathname),
    '../../geeknative-location/geeknative.module.json',
  ), 'utf8'))
  writeFileSync(path.join(dir, 'contracts', 'packages.json'), `${JSON.stringify({ packages: [manifest] }, null, 2)}\n`)

  add(dir, ['android'])

  const gradle = readFileSync(path.join(dir, 'apps', 'android', 'geeknative.packages.gradle.kts'), 'utf8')
  assert.match(gradle, /implementation\("dev\.geeknative:location:0\.1\.0"\)/)
  assert.equal(existsSync(path.join(dir, 'apps', 'ios')), false)
  const web = readJson(path.join(dir, 'apps', 'web', 'package.json'))
  assert.equal(web.dependencies?.['@geeknative/location'], undefined)
})

test('add refuses a platform the project already has and writes nothing', async () => {
  const dir = path.join(tempDir(), 'web-only')
  await create(dir, { platforms: ['web'], install: false, git: false })
  const before = readFileSync(path.join(dir, 'contracts', 'app.json'), 'utf8')
  await assert.rejects(Promise.resolve().then(() => add(dir, ['web'])), /web is already in this project/)
  assert.equal(readFileSync(path.join(dir, 'contracts', 'app.json'), 'utf8'), before)
  assert.ok(!existsSync(path.join(dir, 'apps', 'ios')))
})
