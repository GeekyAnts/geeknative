import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { create, doctorChecks, rewriteRootDoc } from '../src/commands/create.js'
import { gen } from '../src/commands/gen.js'
import { MANAGED_BLOCK_FILES, MANAGED_FILES } from '../src/lib/managed.js'
import { PACKAGE_DIR, packageVersion } from '../src/lib/project.js'
import { readJson, TEMPLATE, tempDir } from './helpers.js'

test('create copies the template and applies the app identity everywhere', async () => {
  const dir = path.join(tempDir(), 'acme-notes')
  await create(dir, { name: 'Acme Notes', id: 'com.acme.notes', install: false, git: false })

  const app = readJson(path.join(dir, 'contracts', 'app.json'))
  assert.equal(app.name, 'Acme Notes')
  assert.equal(app.id, 'com.acme.notes')
  assert.equal(app.ios.bundleIdentifier, 'com.acme.notes')
  assert.equal(app.ios.buildNumber, 1)
  assert.equal(app.android.package, 'com.acme.notes')
  assert.equal(app.android.versionCode, 1)
  assert.equal(app.web.name, 'Acme Notes')
  assert.equal(app.icon.image, 'icon.png')

  const pkg = readJson(path.join(dir, 'package.json'))
  assert.equal(pkg.name, 'acme-notes')
  // From a checkout, the project is pinned to a snapshot, not linked to the checkout itself.
  const snapshot = pkg.devDependencies.geeknative.match(/^file:(\.geeknative\/geeknative-[\d.]+-[0-9a-f]+(-dirty)?\.tgz)$/)
  assert.ok(snapshot, `expected a snapshot dependency, got ${pkg.devDependencies.geeknative}`)
  assert.ok(existsSync(path.join(dir, snapshot[1])), 'the snapshot tarball is in the project')
  const packed = execFileSync('tar', ['-tzf', path.join(dir, snapshot[1])], { encoding: 'utf8' })
  assert.match(packed, /package\/logic\/Cargo.toml/)
  assert.doesNotMatch(packed, /logic\/target\//)

  assert.ok(existsSync(path.join(dir, '.gitignore')), '_gitignore becomes .gitignore')
  assert.ok(existsSync(path.join(dir, 'package-lock.json')), 'the template lockfile is copied')
  assert.ok(!existsSync(path.join(dir, '_gitignore')))
  assert.match(readFileSync(path.join(dir, 'README.md'), 'utf8'), /^# Acme Notes$/m)
  assert.match(readFileSync(path.join(dir, 'apps', 'ios', 'Config', 'Identity.xcconfig'), 'utf8'), /APP_BUNDLE_ID = com\.acme\.notes/)
  assert.match(readFileSync(path.join(dir, 'apps', 'android', 'app', 'identity.properties'), 'utf8'), /applicationId=com\.acme\.notes/)
  assert.doesNotThrow(() => gen(dir, { check: true, quiet: true }), 'generated code matches the new identity')

  for (const artifact of ['node_modules', 'apps/ios/.build', 'apps/android/.gradle', 'apps/android/app/build', '.geeknative/logs']) {
    assert.ok(!existsSync(path.join(dir, artifact)), `${artifact} must not be copied`)
  }

  const lock = readJson(path.join(dir, '.geeknative', 'lock.json'))
  assert.equal(lock.geeknative, packageVersion())
  for (const file of MANAGED_FILES) assert.match(lock.files[file], /^sha256-[0-9a-f]{64}$/, file)
  assert.ok(lock.files['.geeknative/playbooks/feature.md'], 'managed folders are hashed file by file')
  for (const file of MANAGED_BLOCK_FILES) assert.match(lock.blocks[file], /^sha256-/, file)
})

test('create --link follows the checkout instead of pinning a snapshot', async () => {
  const dir = path.join(tempDir(), 'linked-app')
  await create(dir, { install: false, git: false, link: true })
  const pkg = readJson(path.join(dir, 'package.json'))
  assert.equal(pkg.devDependencies.geeknative, `file:${PACKAGE_DIR}`)
  assert.deepEqual(readdirSync(path.join(dir, '.geeknative')).filter((f) => f.endsWith('.tgz')), [])
})

test('create derives the name and ID from the folder name', async () => {
  const dir = path.join(tempDir(), 'my-cool-app')
  await create(dir, { install: false, git: false })
  const app = readJson(path.join(dir, 'contracts', 'app.json'))
  assert.equal(app.name, 'My Cool App')
  assert.equal(app.id, 'com.example.mycoolapp')
  assert.equal(app.consistency, 'adapted')
  assert.deepEqual(app.platforms, ['ios', 'android', 'web'])
})

test('create refuses a folder that is not empty', async () => {
  const dir = tempDir()
  writeFileSync(path.join(dir, 'existing.txt'), 'keep me')
  await assert.rejects(create(dir, { install: false, git: false }), /isn't empty/)
})

test('create rejects an invalid app ID before writing anything', async () => {
  const dir = path.join(tempDir(), 'bad-id')
  await assert.rejects(create(dir, { id: 'not a bundle id', install: false, git: false }), /reverse-DNS/)
  assert.ok(!existsSync(dir))
})

test('create respects --consistency and records the decision', async () => {
  const dir = path.join(tempDir(), 'strict-app')
  await create(dir, { consistency: 'strict', install: false, git: false })
  const app = readJson(path.join(dir, 'contracts', 'app.json'))
  assert.equal(app.consistency, 'strict')
  const decisions = readFileSync(path.join(dir, 'spec', 'decisions.md'), 'utf8')
  assert.match(decisions, /## \d{4}-\d{2}-\d{2}: Cross-platform consistency\n\nConfigured as \*\*strict\*\*: same features, screens and behavior on every platform, with native controls\.\n/)
  assert.match(decisions, /## \d{4}-\d{2}-\d{2}: Platforms\n\nMaintaining \*\*iOS, Android and web\*\*\.\n$/)
})

test('create keeps only the selected apps', async () => {
  const dir = path.join(tempDir(), 'web-only')
  await create(dir, { platforms: ['web'], install: false, git: false })

  assert.ok(existsSync(path.join(dir, 'apps', 'web')))
  assert.ok(!existsSync(path.join(dir, 'apps', 'ios')))
  assert.ok(!existsSync(path.join(dir, 'apps', 'android')))
  assert.ok(!existsSync(path.join(dir, '.claude', 'agents', 'ios-engineer.md')))
  assert.ok(existsSync(path.join(dir, '.claude', 'agents', 'web-engineer.md')))
  const settings = readJson(path.join(dir, '.claude', 'settings.json'))
  const matchers = settings.hooks.SubagentStart.map((/** @type {{ matcher: string }} */ hook) => hook.matcher)
  assert.deepEqual(matchers, ['web-engineer'])

  const pkg = readJson(path.join(dir, 'package.json'))
  assert.deepEqual(pkg.workspaces, ['apps/web'])
  assert.equal(pkg.scripts.dev, 'npm run dev --workspace apps/web')
  assert.deepEqual(readJson(path.join(dir, 'contracts', 'app.json')).platforms, ['web'])
  assert.match(readFileSync(path.join(dir, 'spec', 'features', 'home.md'), 'utf8'), /status:\n  web: done\n/)
  assert.doesNotMatch(readFileSync(path.join(dir, 'spec', 'features', 'home.md'), 'utf8'), /ios:|android:/)
  assert.match(readFileSync(path.join(dir, 'spec', 'parity.md'), 'utf8'), /\| Feature \| Web \|/)
  assert.doesNotMatch(readFileSync(path.join(dir, 'spec', 'parity.md'), 'utf8'), /\| iOS \|/)
  const readme = readFileSync(path.join(dir, 'README.md'), 'utf8')
  assert.match(readme, /Native web apps/)
  assert.doesNotMatch(readme, /make run-ios/)
  assert.match(readme, /`make doctor` checks Node\./)
  assert.doesNotMatch(readme, /Android SDK|Xcode/)
  const product = readFileSync(path.join(dir, 'PRODUCT.md'), 'utf8')
  assert.match(product, /\| Web \| React, TanStack Start \|/)
  assert.doesNotMatch(product, /\| Android \|/)
  const tokenHeader = readFileSync(path.join(dir, 'DESIGN.md'), 'utf8').split('\n').find((line) => line.startsWith('| Token |'))
  assert.ok(tokenHeader)
  assert.match(tokenHeader, /Web/)
  assert.doesNotMatch(tokenHeader, /Android/)
  const agents = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')
  assert.match(agents, /web \(React \+ TanStack Start\)/)
  assert.doesNotMatch(agents, /make check-android/)
  assert.doesNotMatch(agents, /make build-android/)
  assert.doesNotMatch(agents, /make run-all/)
  assert.doesNotThrow(() => gen(dir, { check: true, quiet: true }))
})

test('create stores a pair of platforms in canonical order', async () => {
  const dir = path.join(tempDir(), 'mobile')
  await create(dir, { platforms: ['android', 'ios'], install: false, git: false })
  assert.deepEqual(readJson(path.join(dir, 'contracts', 'app.json')).platforms, ['ios', 'android'])
  assert.ok(!existsSync(path.join(dir, 'apps', 'web')))
  const pkg = readJson(path.join(dir, 'package.json'))
  assert.equal(pkg.workspaces, undefined)
  const readme = readFileSync(path.join(dir, 'README.md'), 'utf8')
  assert.match(readme, /Native iOS and Android apps/)
  assert.match(readme, /`make doctor` checks Xcode, the Android SDK, Java and Node\./)
  const product = readFileSync(path.join(dir, 'PRODUCT.md'), 'utf8')
  assert.match(product, /\| Android \|/)
  assert.doesNotMatch(product, /\| Web \|/)
  assert.doesNotMatch(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), /make check-web/)
})

test('rewriteRootDoc keeps an iOS and web project off Android', () => {
  const agents = rewriteRootDoc('AGENTS.md', readFileSync(path.join(TEMPLATE, 'AGENTS.md'), 'utf8'), ['ios', 'web'])
  assert.match(agents, /iOS \(SwiftUI\) and web \(React \+ TanStack Start\)/)
  assert.doesNotMatch(agents, /Android \(Kotlin/)
  assert.doesNotMatch(agents, /make check-android/)
  assert.doesNotMatch(agents, /make build-android/)
  assert.match(agents, /launches iOS from the same terminal/)
  const design = rewriteRootDoc('DESIGN.md', readFileSync(path.join(TEMPLATE, 'DESIGN.md'), 'utf8'), ['ios', 'web'])
  const tokenHeader = design.split('\n').find((line) => line.startsWith('| Token |'))
  assert.equal(tokenHeader, '| Token | iOS | Web (Tailwind) |')
  assert.match(design, /One font family for the apps in this project/)
})

test('native logic drops the shared Rust instructions', () => {
  const agents = rewriteRootDoc('AGENTS.md', readFileSync(path.join(TEMPLATE, 'AGENTS.md'), 'utf8'), ['ios', 'android', 'web'], 'native')
  assert.match(agents, /Do not add `logic\/`/)
  assert.doesNotMatch(agents, /<!-- shared-logic:begin -->/)
  assert.doesNotMatch(agents, /playbooks\/logic\.md/)
  assert.doesNotMatch(agents, /make packages/)
  assert.doesNotMatch(agents, /make add-package/)
})

test('doctorChecks names only the toolchains for the selected apps', () => {
  assert.equal(doctorChecks(['ios', 'web']), 'Xcode and Node')
  assert.equal(doctorChecks(['web']), 'Node')
  assert.equal(doctorChecks(['ios', 'android', 'web']), 'Xcode, the Android SDK and Node')
  assert.equal(doctorChecks(['ios', 'android'], { java: true }), 'Xcode, the Android SDK, Java and Node')
  assert.equal(doctorChecks(['android'], { java: true }), 'the Android SDK, Java and Node')
})

test('create rejects an unknown platform before writing anything', async () => {
  const dir = path.join(tempDir(), 'bad-platforms')
  await assert.rejects(create(dir, { platforms: /** @type {any} */ (['desktop']), install: false, git: false }), /"platforms" has "desktop"/)
  assert.ok(!existsSync(dir))
})

test('create defaults to separate apps and drops the Rust crate', async () => {
  const dir = path.join(tempDir(), 'native-app')
  await create(dir, { install: false, git: false })
  assert.equal(readJson(path.join(dir, 'contracts', 'app.json')).logic, 'native')
  assert.ok(!existsSync(path.join(dir, 'logic', 'Cargo.toml')))
  assert.ok(!existsSync(path.join(dir, 'apps', 'ios', 'App', 'Core', 'LogicSdk.swift')))
  assert.ok(!existsSync(path.join(dir, 'apps', 'web', 'src', 'generated', 'logic')))
  assert.doesNotMatch(readFileSync(path.join(dir, 'apps', 'ios', 'Config', 'App.xcconfig'), 'utf8'), /LOGIC_DEVICE|LOGIC_SIMULATOR/)
  const viewModel = readFileSync(path.join(dir, 'apps', 'ios', 'App', 'Features', 'Settings', 'SettingsViewModel.swift'), 'utf8')
  assert.doesNotMatch(viewModel, /^\/\/ GENERATED by geeknative/)
  assert.match(viewModel, /func selectAppearance/)
  assert.doesNotMatch(readFileSync(path.join(dir, 'apps', 'web', 'src', 'features', 'settings', 'settingsViewModel.ts'), 'utf8'), /generated\/logic/)
  const agents = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')
  assert.doesNotMatch(agents, /playbooks\/logic\.md/)
  assert.doesNotMatch(agents, /make add-package/)
  assert.ok(!existsSync(path.join(dir, 'apps', 'ios', 'App', 'Core', 'LogicRealtime.swift')))
  assert.doesNotThrow(() => gen(dir, { check: true, quiet: true }))
})

test('create --logic shared keeps the crate', async () => {
  const dir = path.join(tempDir(), 'shared-app')
  await create(dir, { logic: 'shared', install: false, git: false })
  assert.equal(readJson(path.join(dir, 'contracts', 'app.json')).logic, 'shared')
  assert.ok(existsSync(path.join(dir, 'logic', 'Cargo.toml')))
  assert.ok(existsSync(path.join(dir, 'apps', 'ios', 'App', 'Core', 'LogicSdk.swift')))
  assert.match(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), /playbooks\/logic\.md/)
})

test('create rejects an unknown logic mode before writing anything', async () => {
  const dir = path.join(tempDir(), 'bad-logic')
  await assert.rejects(create(dir, { logic: /** @type {any} */ ('wasm'), install: false, git: false }), /--logic must be "native" or "shared"/)
  assert.ok(!existsSync(dir))
})

test('create rejects an invalid consistency level before writing anything', async () => {
  const dir = path.join(tempDir(), 'bad-consistency')
  await assert.rejects(create(dir, { consistency: 'loose', install: false, git: false }), /"consistency", when given, must be "strict" or "adapted"/)
  assert.ok(!existsSync(dir))
})
