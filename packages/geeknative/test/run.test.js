import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { main } from '../src/cli.js'
import { assertAndroidHotReloadSetup, assertIosHotReloadSetup, materializeAndroidAgent, run } from '../src/commands/run.js'
import { CliError } from '../src/lib/log.js'
import { TEMPLATE, tempDir, tempProject } from './helpers.js'

test('run --hot rejects web and all with actionable messages', async () => {
  const dir = tempProject()
  await assert.rejects(() => run(dir, 'web', { hot: true }), (err) => {
    assert.ok(err instanceof CliError)
    assert.match(err.message, /already hot-reloads/)
    return true
  })
  await assert.rejects(() => run(dir, 'all', { hot: true }), (err) => {
    assert.ok(err instanceof CliError)
    assert.match(err.message, /one native platform at a time/)
    return true
  })
})

test('cli forwards --hot to run and rejects dev --hot', async () => {
  const prevCwd = process.cwd()
  process.chdir(TEMPLATE)
  try {
    await assert.rejects(() => main(['dev', '--hot']), (err) => {
      assert.ok(err instanceof CliError)
      assert.match(err.message, /one native platform at a time/)
      return true
    })
    await assert.rejects(() => main(['run', 'web', '--hot']), (err) => {
      assert.ok(err instanceof CliError)
      assert.match(err.message, /already hot-reloads/)
      return true
    })
  } finally {
    process.chdir(prevCwd)
  }
})

test('hot reload setup checks pass on the template and fail on unwired projects', () => {
  assert.doesNotThrow(() => assertIosHotReloadSetup(TEMPLATE))
  assert.doesNotThrow(() => assertAndroidHotReloadSetup(TEMPLATE))

  const bare = tempProject()
  assert.throws(() => assertIosHotReloadSetup(bare), /not wired for `--hot` yet/)
  assert.throws(() => assertAndroidHotReloadSetup(bare), /not wired for `--hot` yet/)

  // Missing InjectionLite in project.pbxproj still fails even if HotReload.swift exists.
  mkdirSync(path.join(bare, 'apps', 'ios', 'App', 'Core'), { recursive: true })
  mkdirSync(path.join(bare, 'apps', 'ios', 'App.xcodeproj'), { recursive: true })
  writeFileSync(path.join(bare, 'apps', 'ios', 'App', 'Core', 'HotReload.swift'), '// stub\n')
  writeFileSync(path.join(bare, 'apps', 'ios', 'App.xcodeproj', 'project.pbxproj'), '// no package\n')
  assert.throws(() => assertIosHotReloadSetup(bare), /InjectionLite/)
})

test('materializeAndroidAgent unpacks 16KB-aligned ELF binaries for arm64-v8a and x86_64', () => {
  const out = materializeAndroidAgent(path.join(tempDir(), 'agent'))
  for (const abi of ['arm64-v8a', 'x86_64']) {
    const so = path.join(out, abi, 'libhotreload_agent.so')
    assert.ok(existsSync(so), `${abi} binary exists`)
    assert.ok(statSync(so).size > 100_000, `${abi} binary is non-trivial`)
    const header = readFileSync(so).subarray(0, 4)
    assert.deepEqual([...header], [0x7f, 0x45, 0x4c, 0x46], `${abi} starts with ELF magic`)
  }
})

test('framework.mk forwards HOT=1 to run-ios and run-android', () => {
  const makefile = readFileSync(path.join(TEMPLATE, '.geeknative', 'framework.mk'), 'utf8')
  assert.match(makefile, /^run-ios:.*\n\t@\$\(ENV_PREFIX\)\$\(GEEKNATIVE\) run ios \$\(if \$\(HOT\),--hot\)$/m)
  assert.match(makefile, /^run-android:.*\n\t@\$\(ENV_PREFIX\)\$\(GEEKNATIVE\) run android \$\(if \$\(HOT\),--hot\)$/m)
})
