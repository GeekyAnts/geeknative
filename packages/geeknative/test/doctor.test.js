import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { checkEnv, firebaseConfigFiles, geeknativeSource } from '../src/commands/doctor.js'
import { MIGRATIONS } from '../src/migrations/registry.js'
import { TEMPLATE, tempDir, tempProject } from './helpers.js'

test('doctor: tells a live link to a checkout from a pinned snapshot and an npm version', () => {
  const root = tempDir()
  const checkout = path.join(tempDir(), 'geeknative')
  mkdirSync(checkout)
  mkdirSync(path.join(root, '.geeknative'))
  writeFileSync(path.join(root, '.geeknative', 'geeknative-0.1.1-abc1234.tgz'), '')

  assert.deepEqual(geeknativeSource(`file:${checkout}`, root), { kind: 'linked', target: checkout })
  assert.deepEqual(geeknativeSource('file:.geeknative/geeknative-0.1.1-abc1234.tgz', root), {
    kind: 'snapshot',
    target: path.join(root, '.geeknative', 'geeknative-0.1.1-abc1234.tgz'),
  })
  assert.deepEqual(geeknativeSource('^0.1.1', root), { kind: 'registry', target: '^0.1.1' })
  assert.deepEqual(geeknativeSource(undefined, root), { kind: 'missing' })
})

test('doctor: copies .env.example for public keys and warns while values are blank', () => {
  const dir = tempProject()
  writeFileSync(
    path.join(dir, '.env.example'),
    [
      'GEEKNATIVE_PUBLIC_TITLE__development=',
      'GEEKNATIVE_PUBLIC_TITLE__staging=',
      'GEEKNATIVE_PUBLIC_TITLE__production=',
      '',
    ].join('\n'),
  )
  const lines = []
  const write = console.log
  console.log = (message) => {
    lines.push(String(message))
  }
  try {
    checkEnv(dir, false)
    assert.equal(existsSync(path.join(dir, '.env')), false)
    assert.match(lines.join('\n'), /GEEKNATIVE_PUBLIC_TITLE__development/)
    lines.length = 0
    checkEnv(dir, true)
    assert.equal(existsSync(path.join(dir, '.env')), true)
    assert.match(lines.join('\n'), /created \.env from \.env\.example/)
    writeFileSync(
      path.join(dir, '.env'),
      [
        'GEEKNATIVE_PUBLIC_TITLE__development=Live',
        'GEEKNATIVE_PUBLIC_TITLE__staging=Live',
        'GEEKNATIVE_PUBLIC_TITLE__production=Live',
        '',
      ].join('\n'),
    )
    lines.length = 0
    checkEnv(dir, false)
    assert.match(lines.join('\n'), /3 keys set in \.env/)
  } finally {
    console.log = write
  }
})

test('doctor: firebase files follow the platforms in the project', () => {
  assert.deepEqual(
    firebaseConfigFiles(['ios', 'android', 'web']).map(([label]) => label),
    [
      '.firebase/service-account.json',
      'apps/ios/App/GoogleService-Info.plist',
      'apps/android/app/google-services.json',
      'apps/web/.env.local',
    ],
  )
  assert.deepEqual(
    firebaseConfigFiles(['android', 'web']).map(([label]) => label),
    ['.firebase/service-account.json', 'apps/android/app/google-services.json', 'apps/web/.env.local'],
  )
  assert.deepEqual(firebaseConfigFiles(['ios']).map(([label]) => label), [
    '.firebase/service-account.json',
    'apps/ios/App/GoogleService-Info.plist',
  ])
  assert.deepEqual(firebaseConfigFiles(['web']).map(([label]) => label), [
    '.firebase/service-account.json',
    'apps/web/.env.local',
  ])
})

test('the firebase platforms migration updates an untouched connect script', () => {
  const migration = MIGRATIONS.find((item) => item.id === 'firebase-project-platforms')
  assert.ok(migration?.run)
  const dir = tempDir()
  mkdirSync(path.join(dir, 'scripts'))
  mkdirSync(path.join(dir, 'admin'))
  writeFileSync(
    path.join(dir, 'scripts/connect-firebase.mjs'),
    "const ios = await ensureApp(token, projectId, 'iosApps', { bundleId: app.id, displayName: app.name })\n",
  )
  writeFileSync(
    path.join(dir, 'scripts/notify.mjs'),
    'export function connectionStatus() {\n  if (!existsSync(credentials)) return { connected: false, projectId: null }\n  return { connected: true, projectId }\n}\n',
  )
  writeFileSync(path.join(dir, 'admin/index.html'), '<option value="ios">iOS only</option>\n')
  assert.deepEqual(migration.run(dir, { dryRun: true }).changed, [
    'scripts/connect-firebase.mjs',
    'scripts/notify.mjs',
    'admin/index.html',
  ])
  assert.match(readFileSync(path.join(dir, 'scripts/connect-firebase.mjs'), 'utf8'), /iosApps/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [
    'scripts/connect-firebase.mjs',
    'scripts/notify.mjs',
    'admin/index.html',
  ])
  assert.equal(
    readFileSync(path.join(dir, 'scripts/connect-firebase.mjs'), 'utf8'),
    readFileSync(path.join(TEMPLATE, 'scripts/connect-firebase.mjs'), 'utf8'),
  )
  assert.match(readFileSync(path.join(dir, 'admin/index.html'), 'utf8'), /function applyPlatforms\(\)/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [])
})

test('the admin responsive migration updates a stock dashboard', () => {
  const migration = MIGRATIONS.find((item) => item.id === 'admin-responsive')
  assert.ok(migration?.run)
  const dir = tempDir()
  mkdirSync(path.join(dir, 'admin'))
  writeFileSync(
    path.join(dir, 'admin/index.html'),
    '<title>geeknative · Notifications</title>\n<form id="composer"></form>\n',
  )
  assert.deepEqual(migration.run(dir, { dryRun: true }).changed, ['admin/index.html'])
  assert.doesNotMatch(readFileSync(path.join(dir, 'admin/index.html'), 'utf8'), /layout:responsive/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, ['admin/index.html'])
  assert.equal(
    readFileSync(path.join(dir, 'admin/index.html'), 'utf8'),
    readFileSync(path.join(TEMPLATE, 'admin/index.html'), 'utf8'),
  )
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [])
})

test('the firestore install rules migration drops the App Check rule check', () => {
  const migration = MIGRATIONS.find((item) => item.id === 'firestore-install-rules')
  assert.ok(migration?.run)
  const dir = tempDir()
  writeFileSync(
    path.join(dir, 'firestore.rules'),
    'function appChecked() {\n  return request.appCheck.token != null;\n}\nallow create, update: if isInstall(collection) && appChecked() && installFields(token);\n',
  )
  assert.deepEqual(migration.run(dir, { dryRun: true }).changed, ['firestore.rules'])
  assert.match(readFileSync(path.join(dir, 'firestore.rules'), 'utf8'), /request\.appCheck/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, ['firestore.rules'])
  assert.equal(
    readFileSync(path.join(dir, 'firestore.rules'), 'utf8'),
    readFileSync(path.join(TEMPLATE, 'firestore.rules'), 'utf8'),
  )
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [])
})
