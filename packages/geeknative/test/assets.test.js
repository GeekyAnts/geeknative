import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'
import { launcherOutputs, readRuntimeAssets } from '../src/codegen/assets.js'
import { generate, staleFiles } from '../src/codegen/index.js'
import { gen } from '../src/commands/gen.js'
import { editJson, outputOf, tempDir, tempProject } from './helpers.js'
import { MIGRATIONS } from '../src/migrations/registry.js'

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

/** @param {string} dir @param {string} relative @param {Buffer | string} data */
function put(dir, relative, data) {
  const file = path.join(dir, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, data)
}

test('runtime assets are copied unchanged and named on every platform', () => {
  const dir = tempProject()
  put(dir, 'assets/images/empty-state.png', PNG)
  put(dir, 'assets/videos/intro.mp4', Buffer.from('video-bytes'))
  put(dir, 'assets/documents/terms.pdf', Buffer.from('%PDF-1.1'))
  put(dir, 'assets/images/.gitkeep', '')

  const outputs = generate(dir)
  const copies = [
    ['apps/ios/App/Generated/Assets/images-empty-state.png', PNG],
    ['apps/android/app/src/main/assets/generated/images/empty-state.png', PNG],
    ['apps/web/src/generated/assets/images/empty-state.png', PNG],
    ['apps/ios/App/Generated/Assets/videos-intro.mp4', Buffer.from('video-bytes')],
    ['apps/android/app/src/main/assets/generated/documents/terms.pdf', Buffer.from('%PDF-1.1')],
  ]
  for (const [suffix, bytes] of copies) {
    const output = outputs.find((item) => item.path === suffix)
    assert.ok(output, suffix)
    assert.ok(Buffer.isBuffer(output.content) && output.content.equals(bytes), `${suffix} was transformed`)
  }
  assert.ok(!outputs.some((item) => item.path.endsWith('.gitkeep')))

  assert.match(outputOf(outputs, 'AppAssets.swift'), /static let emptyState = AppAssets\.file\("images-empty-state\.png"\)/)
  assert.match(outputOf(outputs, 'AppAssets.swift'), /static let intro = AppAssets\.file\("videos-intro\.mp4"\)/)
  assert.match(outputOf(outputs, 'AppAssets.swift'), /static let terms = AppAssets\.file\("documents-terms\.pdf"\)/)
  assert.match(outputOf(outputs, 'AppAssets.kt'), /const val emptyState = "generated\/images\/empty-state\.png"/)
  assert.match(outputOf(outputs, 'assets.ts'), /emptyState: new URL\('\.\/assets\/images\/empty-state\.png', import\.meta\.url\)\.href/)
})

test('a removed runtime asset is deleted from the apps', () => {
  const dir = tempProject()
  put(dir, 'assets/images/logo.png', PNG)
  gen(dir, { quiet: true })
  rmSync(path.join(dir, 'assets/images/logo.png'))
  const { removed } = gen(dir, { quiet: true })
  for (const suffix of [
    'apps/ios/App/Generated/Assets/images-logo.png',
    'apps/android/app/src/main/assets/generated/images/logo.png',
    'apps/web/src/generated/assets/images/logo.png',
  ]) {
    assert.ok(removed.includes(suffix), suffix)
  }
})

test('an asset left behind under the Android assets folder is pruned', () => {
  const dir = tempProject()
  const produced = new Set(generate(dir).map((item) => item.path))
  put(dir, 'apps/android/app/src/main/assets/generated/images/gone.png', PNG)
  const stale = staleFiles(dir, produced)
  assert.ok(stale.includes('apps/android/app/src/main/assets/generated/images/gone.png'))
})

test('runtime asset names and types are checked', () => {
  const dir = tempProject()
  put(dir, 'assets/images/Logo.png', PNG)
  assert.throws(() => readRuntimeAssets(dir), /lowercase words/)

  rmSync(path.join(dir, 'assets/images/Logo.png'))
  put(dir, 'assets/images/notes.txt', 'hello')
  assert.throws(() => readRuntimeAssets(dir), /must be one of/)

  put(dir, 'assets/fonts/Inter.ttf', 'font')
  assert.throws(() => readRuntimeAssets(dir), /contracts\/fonts/)
})

/** @param {number} width @param {number} height */
const png = (width, height, color = { r: 79, g: 70, b: 229 }) =>
  sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer()

test('icon.png becomes the iOS set, Android densities, Play icon and favicon', async () => {
  const dir = tempProject()
  put(dir, 'assets/icon.png', await png(1024, 1024))
  const first = launcherOutputs(dir)
  const second = launcherOutputs(dir)
  assert.deepEqual(first.warnings, [])
  const byPath = (/** @type {{ path: string, content: string | Buffer }[]} */ outputs, suffix) => {
    const output = outputs.find((item) => item.path.endsWith(suffix))
    assert.ok(output, suffix)
    return output.content
  }
  assert.deepEqual(byPath(first.outputs, 'icon-1024.png'), byPath(second.outputs, 'icon-1024.png'))
  const catalog = JSON.parse(String(byPath(first.outputs, 'AppIcon.appiconset/Contents.json')))
  assert.equal(catalog.images.length, 18)
  assert.ok(catalog.images.some((slot) => slot.idiom === 'ipad' && slot.size === '83.5x83.5'))
  assert.ok(catalog.images.some((slot) => slot.idiom === 'ios-marketing' && slot.size === '1024x1024'))
  for (const [folder, size] of [
    ['mipmap-mdpi', 48],
    ['mipmap-hdpi', 72],
    ['mipmap-xhdpi', 96],
    ['mipmap-xxhdpi', 144],
    ['mipmap-xxxhdpi', 192],
  ]) {
    const launcher = byPath(first.outputs, `${folder}/ic_launcher.png`)
    const round = byPath(first.outputs, `${folder}/ic_launcher_round.png`)
    assert.ok(Buffer.isBuffer(launcher) && launcher.equals(/** @type {Buffer} */ (round)))
    assert.equal((await sharp(launcher).metadata()).width, size)
  }
  assert.equal((await sharp(/** @type {Buffer} */ (byPath(first.outputs, 'ic_launcher-playstore.png'))).metadata()).width, 512)
  const ico = /** @type {Buffer} */ (byPath(first.outputs, 'favicon.ico'))
  assert.equal(ico.readUInt16LE(2), 1)
  assert.equal(ico.readUInt16LE(4), 3)
  const xml = String(byPath(first.outputs, 'mipmap-anydpi-v26/ic_launcher.xml'))
  assert.match(xml, /@color\/ic_launcher_background/)
  assert.doesNotMatch(xml, /monochrome/)
})

test('android foreground and background become adaptive layers, and monochrome is optional', async () => {
  const dir = tempProject()
  put(dir, 'assets/icon.png', await png(1024, 1024))
  put(dir, 'assets/android/foreground.png', await png(432, 432))
  assert.throws(() => launcherOutputs(dir), /background\.png is missing/)
  put(dir, 'assets/android/background.png', await png(432, 432))
  const pair = launcherOutputs(dir)
  const xml = String(pair.outputs.find((item) => item.path.endsWith('ic_launcher.xml'))?.content)
  assert.match(xml, /@mipmap\/ic_launcher_background/)
  assert.doesNotMatch(xml, /monochrome/)
  assert.equal((await sharp(/** @type {Buffer} */ (pair.outputs.find((item) => item.path.endsWith('mipmap-xxxhdpi/ic_launcher_foreground.png'))?.content)).metadata()).width, 432)
  put(dir, 'assets/android/monochrome.png', await png(432, 432))
  const themed = String(launcherOutputs(dir).outputs.find((item) => item.path.endsWith('ic_launcher.xml'))?.content)
  assert.match(themed, /monochrome android:drawable="@mipmap\/ic_launcher_monochrome"/)
})

test('icon validation rejects a bad master and a short adaptive layer', async () => {
  const dir = tempProject()
  put(dir, 'assets/icon.png', Buffer.from('not a png'))
  assert.throws(() => launcherOutputs(dir), /not a readable PNG/)
  put(dir, 'assets/icon.png', await png(1024, 512))
  assert.throws(() => launcherOutputs(dir), /must be square/)
  put(dir, 'assets/icon.png', await png(128, 128))
  assert.throws(() => launcherOutputs(dir), /at least 1024x1024/)
  put(dir, 'assets/icon.png', await png(1024, 1024))
  put(dir, 'assets/android/foreground.png', await png(64, 64))
  put(dir, 'assets/android/background.png', await png(64, 64))
  assert.throws(() => launcherOutputs(dir), /at least 432x432/)
  rmSync(path.join(dir, 'assets/android'), { recursive: true })
  put(dir, 'assets/android/monochrome.png', await png(432, 432))
  assert.throws(() => launcherOutputs(dir), /needs foreground\.png and background\.png/)
})

test('launcher images are written by check and are not compared', async () => {
  const dir = tempProject()
  put(dir, 'assets/icon.png', await png(1024, 1024))
  const rendered = launcherOutputs(dir)
  assert.ok(rendered.outputs.find((item) => item.path.endsWith('icon-1024.png'))?.local)
  assert.ok(rendered.outputs.find((item) => item.path.endsWith('favicon.ico'))?.local)
  assert.ok(!rendered.outputs.find((item) => item.path.endsWith('Contents.json'))?.local)
  gen(dir, { quiet: true })
  for (const relative of [
    'apps/ios/App/Generated/AppIcon.xcassets/AppIcon.appiconset/icon-1024.png',
    'apps/android/app/src/main/res/mipmap-mdpi/ic_launcher.png',
    'apps/android/app/src/main/ic_launcher-playstore.png',
    'apps/web/public/favicon.ico',
  ]) {
    rmSync(path.join(dir, relative))
  }
  assert.doesNotThrow(() => gen(dir, { check: true, quiet: true }))
  for (const relative of [
    'apps/ios/App/Generated/AppIcon.xcassets/AppIcon.appiconset/icon-1024.png',
    'apps/android/app/src/main/res/mipmap-mdpi/ic_launcher.png',
    'apps/android/app/src/main/ic_launcher-playstore.png',
    'apps/web/public/favicon.ico',
  ]) {
    assert.ok(existsSync(path.join(dir, relative)), relative)
  }
})

test('a project with no assets/ does not warn about the icon', () => {
  const { warnings, outputs } = launcherOutputs(tempProject())
  assert.deepEqual(warnings, [])
  assert.ok(!outputs.some((item) => item.path.endsWith('icon-1024.png')))
})

test('a missing icon.png warns and leaves an existing launcher icon alone', async () => {
  const dir = tempProject()
  mkdirSync(path.join(dir, 'assets'), { recursive: true })
  const legacy = 'apps/ios/App/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png'
  const favicon = 'apps/web/public/favicon.svg'
  put(dir, legacy, PNG)
  put(dir, favicon, '<svg xmlns="http://www.w3.org/2000/svg"/>')
  const { warnings, outputs } = launcherOutputs(dir)
  assert.deepEqual(warnings, ['assets/icon.png is missing, so the current app icon was left in place.'])
  assert.equal(outputs.length, 0)
  const kept = gen(dir, { quiet: true })
  assert.ok(!kept.removed.some((file) => file.includes('AppIcon') || file.endsWith('favicon.svg')))
  assert.ok(existsSync(path.join(dir, legacy)))
  assert.ok(existsSync(path.join(dir, favicon)))

  put(dir, 'assets/icon.png', await png(1024, 1024))
  const replaced = gen(dir, { quiet: true })
  assert.ok(replaced.removed.includes(legacy))
  assert.ok(replaced.removed.includes(favicon))
  assert.ok(!existsSync(path.join(dir, legacy)))
  assert.ok(!existsSync(path.join(dir, favicon)))
})

test('icon.image and icon.android.foregroundImage choose the source files', async () => {
  const dir = tempProject()
  put(dir, 'assets/brand.png', await png(1024, 1024, { r: 10, g: 20, b: 30 }))
  put(dir, 'assets/layers/foreground.png', await png(432, 432, { r: 200, g: 10, b: 10 }))
  put(dir, 'assets/layers/background.png', await png(432, 432, { r: 10, g: 10, b: 200 }))
  editJson(path.join(dir, 'contracts', 'app.json'), (app) => {
    app.icon = {
      image: 'brand.png',
      android: { foregroundImage: 'layers/foreground.png', backgroundImage: 'layers/background.png' },
    }
  })
  const outputs = generate(dir)
  assert.ok(outputs.some((item) => item.path.endsWith('AppIcon.appiconset/icon-1024.png')))
  assert.match(outputOf(outputs, 'mipmap-anydpi-v26/ic_launcher.xml'), /@mipmap\/ic_launcher_background/)
  assert.ok(!outputs.some((item) => item.path.includes('brand.png')), 'the icon source is not copied as a runtime image')
  const foreground = outputs.find((item) => item.path.endsWith('mipmap-xxxhdpi/ic_launcher_foreground.png'))
  assert.ok(foreground && Buffer.isBuffer(foreground.content))
  const pixel = await sharp(foreground.content).raw().toBuffer()
  assert.ok(pixel[0] > pixel[2], 'the adaptive foreground comes from the named file')

  editJson(path.join(dir, 'contracts', 'app.json'), (app) => {
    app.icon = { image: 'missing.png' }
  })
  assert.throws(() => generate(dir), /assets\/missing\.png is missing/)
})

test('adaptive layers without a master icon fail', async () => {
  const dir = tempProject()
  put(dir, 'assets/android/foreground.png', await png(432, 432))
  put(dir, 'assets/android/background.png', await png(432, 432))
  assert.throws(() => launcherOutputs(dir), /needs assets\/icon\.png/)
})

test('the favicon migration rewrites only the old svg link', () => {
  const migration = MIGRATIONS.find((item) => item.id === 'favicon-ico')
  assert.ok(migration?.run)
  const dir = tempDir()
  const relative = 'apps/web/src/routes/__root.tsx'
  const file = path.join(dir, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `links: [\n      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },\n    ]\n`)
  assert.deepEqual(migration.run(dir, { dryRun: true }).changed, [relative])
  assert.match(readFileSync(file, 'utf8'), /favicon\.svg/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [relative])
  assert.match(readFileSync(file, 'utf8'), /href: '\/favicon\.ico'/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [])
})

test('the logic log migration inserts the vite plugin once', () => {
  const migration = MIGRATIONS.find((item) => item.id === 'logic-log-plugin')
  assert.ok(migration?.run)
  const dir = tempDir()
  const relative = 'apps/web/vite.config.ts'
  const file = path.join(dir, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  const original = "import { geeknativeWasm } from './wasm-plugin.ts'\nexport default { plugins: [geeknativeWasm(), tailwindcss()] }\n"
  writeFileSync(file, original)
  assert.deepEqual(migration.run(dir, { dryRun: true }).changed, [relative, 'apps/web/logic-log-plugin.ts'])
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.equal(existsSync(path.join(dir, 'apps/web/logic-log-plugin.ts')), false)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [relative, 'apps/web/logic-log-plugin.ts'])
  assert.match(readFileSync(file, 'utf8'), /geeknativeLogicLog\(\)/)
  assert.equal(existsSync(path.join(dir, 'apps/web/logic-log-plugin.ts')), true)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [])
})

test('the dev error migration mounts the overlay once', () => {
  const migration = MIGRATIONS.find((item) => item.id === 'dev-error-overlay')
  assert.ok(migration?.run)
  const dir = tempDir()
  const web = 'apps/web/src/routes/__root.tsx'
  const rootView = 'apps/ios/App/Core/RootView.swift'
  mkdirSync(path.join(dir, 'apps/web/src/routes'), { recursive: true })
  mkdirSync(path.join(dir, 'apps/ios/App/Core'), { recursive: true })
  writeFileSync(
    path.join(dir, web),
    "import { AppearanceEffect, appearanceScript } from '#/core/AppearanceEffect'\n      <AppearanceEffect />\n",
  )
  writeFileSync(
    path.join(dir, rootView),
    'path = (note.object as? String) == "settings" ? [.settings] : []\n        }\n    }\n',
  )
  const first = migration.run(dir, { dryRun: false }).changed
  assert.ok(first.includes(web))
  assert.ok(first.includes(rootView))
  assert.ok(first.includes('apps/web/src/core/DevErrorOverlay.tsx'))
  assert.match(readFileSync(path.join(dir, web), 'utf8'), /<DevErrorOverlay \/>/)
  assert.match(readFileSync(path.join(dir, rootView), 'utf8'), /DevErrorOverlay\(\)/)
  assert.deepEqual(migration.run(dir, { dryRun: false }).changed, [])
})
