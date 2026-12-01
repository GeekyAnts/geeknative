import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { main } from '../src/cli.js'
import { assertAndroidHotReloadSetup, assertIosHotReloadSetup, classifyAndroidHotReloadLine, iosHotReloadNeedsRebuild, materializeAndroidAgent, run } from '../src/commands/run.js'
import { CliError } from '../src/lib/log.js'
import { TEMPLATE, tempDir, tempProject } from './helpers.js'

test('run --hot rejects web and accepts all once the project is wired', async () => {
  const dir = tempProject()
  await assert.rejects(() => run(dir, 'web', { hot: true }), (err) => {
    assert.ok(err instanceof CliError)
    assert.match(err.message, /already hot-reloads/)
    return true
  })
  await assert.rejects(() => run(dir, 'all', { hot: true }), (err) => {
    assert.ok(err instanceof CliError)
    assert.match(err.message, /not wired for `--hot` yet/)
    return true
  })
  await assert.rejects(() => run(TEMPLATE, 'all', { hot: true }), (err) => {
    assert.ok(err instanceof CliError)
    assert.match(err.message, /needs a terminal/)
    return true
  })
})

test('cli forwards --hot to run and dev --hot reaches the session', async () => {
  const prevCwd = process.cwd()
  process.chdir(TEMPLATE)
  try {
    await assert.rejects(() => main(['dev', '--hot']), (err) => {
      assert.ok(err instanceof CliError)
      assert.match(err.message, /needs a terminal/)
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

test('classifyAndroidHotReloadLine keeps body edits in process and flags structural failures', () => {
  assert.equal(classifyAndroidHotReloadLine('✓ reloaded 2 class(es) in 6041ms [tier1: remember state preserved]'), false)
  assert.equal(
    classifyAndroidHotReloadLine('✗ incompatible change: RedefineClasses failed: JVMTI_ERROR_UNSUPPORTED_REDEFINITION_METHOD_ADDED'),
    true,
  )
  assert.equal(
    classifyAndroidHotReloadLine("nothing applied, 1 changed class(es) not currently loaded (still running the installed APK's version until the next full rebuild)"),
    true,
  )
  assert.equal(classifyAndroidHotReloadLine('agent socket timed out after 15s, device/app may be unresponsive'), true)
  assert.equal(classifyAndroidHotReloadLine('✗ device error: adb lost the app process'), true)
})

test('ios hot reload rebuilds for catalogs and new files, and ignores test sources', () => {
  assert.equal(iosHotReloadNeedsRebuild('Generated/Localizable.xcstrings'), true)
  assert.equal(iosHotReloadNeedsRebuild('Generated/Colors.xcassets/primary.colorset/Contents.json'), true)
  assert.equal(iosHotReloadNeedsRebuild('Info.plist'), true)
  assert.equal(iosHotReloadNeedsRebuild('🔥 ⚠️ Valid object path not found. Modify a file and build.'), true)
  assert.equal(iosHotReloadNeedsRebuild('AppTests/HomeTests.swift'), false)
  assert.equal(iosHotReloadNeedsRebuild('apps/ios/AppUITests/HomeUITests.swift'), false)
  assert.equal(iosHotReloadNeedsRebuild('Features/Home/HomeScreen.swift'), false)
})

test('framework.mk forwards HOT=1 or the hot goal to run-ios and run-android', () => {
  const makefile = readFileSync(path.join(TEMPLATE, '.geeknative', 'framework.mk'), 'utf8')
  assert.match(makefile, /^run-ios:.*\n\t@\$\(ENV_PREFIX\)\$\(GEEKNATIVE\) run ios \$\(HOT_FLAG\)$/m)
  assert.match(makefile, /^run-android:.*\n\t@\$\(ENV_PREFIX\)\$\(GEEKNATIVE\) run android \$\(HOT_FLAG\)$/m)
  assert.match(makefile, /^HOT_FLAG = \$\(if \$\(or \$\(HOT\),\$\(filter hot,\$\(MAKECMDGOALS\)\)\),--hot\)$/m)
  assert.match(makefile, /^hot: ## Add to run-ios, run-android, or run-all for live UI hot reload \(Make rejects --hot\)\n\t@:$/m)
})
