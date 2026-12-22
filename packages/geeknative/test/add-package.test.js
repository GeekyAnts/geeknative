// @ts-check
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { generate } from '../src/codegen/index.js'
import { posixRelative } from '../src/codegen/packages.js'
import { LOGIC_CRATE, LOGIC_SERVICES } from '../src/logic/layout.js'
import { addPackage, formatPackageList, listCapabilityPackages, renderGradlePackages, renderPackageSwift, stampCargo, stampSdkCore } from '../src/commands/add-package.js'

const LOCATION = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../geeknative-location',
)

const MAPS = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../geeknative-maps',
)

const TEMPLATE_CONTRACTS = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../../template/contracts',
)

function makeProject() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'geeknative-add-package-'))
  cpSync(TEMPLATE_CONTRACTS, path.join(root, 'contracts'), { recursive: true })
  mkdirSync(path.join(root, 'core', 'crates', 'app', 'src'), { recursive: true })
  mkdirSync(path.join(root, 'core', 'crates', 'services'), { recursive: true })
  mkdirSync(path.join(root, 'core', 'crates', 'modules', 'settings'), { recursive: true })
  writeFileSync(path.join(root, 'core', 'Cargo.toml'), '[workspace]\nresolver = "2"\nmembers = ["crates/app"]\n')
  mkdirSync(path.join(root, 'apps', 'ios'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'android'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'web'), { recursive: true })
  writeFileSync(
    path.join(root, 'core', 'crates', 'app', 'Cargo.toml'),
    '[package]\nname = "logic"\nversion = "0.1.0"\n\n[dependencies]\nserde = { version = "1", features = ["derive"] }\n',
  )
  writeFileSync(path.join(root, 'core', 'crates', 'app', 'src', 'lib.rs'), 'pub mod sdk;\n')
  writeFileSync(path.join(root, 'core', 'crates', 'services', 'Cargo.toml'), '[package]\nname = "services"\nversion = "0.1.0"\n\n[dependencies]\nplatform = { path = "../platform" }\n')
  writeFileSync(path.join(root, 'core', 'crates', 'modules', 'settings', 'Cargo.toml'), '[package]\nname = "settings"\nversion = "0.1.0"\n\n[dependencies]\n')
  writeFileSync(path.join(root, 'apps', 'web', 'package.json'), `${JSON.stringify({ name: 'web', dependencies: {} }, null, 2)}\n`)
  writeFileSync(path.join(root, 'apps', 'android', 'settings.gradle.kts'), 'include(":app")\n')
  writeFileSync(
    path.join(root, 'apps', 'android', 'build.gradle.kts'),
    'plugins {\n    alias(libs.plugins.android.application) apply false\n}\n',
  )
  mkdirSync(path.join(root, 'apps', 'android', 'gradle'), { recursive: true })
  writeFileSync(
    path.join(root, 'apps', 'android', 'gradle', 'libs.versions.toml'),
    '[plugins]\nandroid-application = { id = "com.android.application", version.ref = "agp" }\n',
  )
  mkdirSync(path.join(root, 'apps', 'android', 'app'), { recursive: true })
  writeFileSync(
    path.join(root, 'apps', 'android', 'app', 'build.gradle.kts'),
    `val geeknativePackageCoordinates = rootProject.file("geeknative.packages.gradle.kts")
    .readLines()
    .mapNotNull { line -> Regex("""implementation\\("([^"]+)"\\)""").find(line.trim())?.groupValues?.get(1) }

dependencies {
    geeknativePackageCoordinates.forEach { implementation(it) }
}
`,
  )
  return root
}

test('a crate name resolves to the package directory in this checkout', () => {
  const listed = listCapabilityPackages()
  const camera = listed.find((pkg) => pkg.crate === 'geeknative-camera')
  assert.ok(camera)
  assert.match(camera.summary, /camera/i)
  assert.match(formatPackageList(listed), /geeknative-camera/)

  const root = makeProject()
  try {
    const pkg = addPackage(root, 'geeknative-camera', { runGen: false, install: false, quiet: true })
    assert.equal(pkg.id, 'camera')
    const recorded = JSON.parse(readFileSync(path.join(root, 'contracts', 'packages.json'), 'utf8'))
    assert.match(recorded.packages[0].local.package, /geeknative-camera$/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('add-package writes crates.io, npm, Swift, and Maven coordinates and gen registers the plugin', () => {
  const root = makeProject()
  try {
    const pkg = addPackage(root, LOCATION, { runGen: false, install: false, quiet: true })
    assert.equal(pkg.id, 'location')

    const recorded = JSON.parse(readFileSync(path.join(root, 'contracts', 'packages.json'), 'utf8'))
    assert.equal(recorded.packages[0].rust.crate, 'geeknative-location')
    assert.equal(recorded.packages[0].rust.version, '0.1.0')
    assert.equal(recorded.packages[0].rust.sdkCore, '0.1.0')
    assert.equal(recorded.packages[0].npm.name, '@geeknative/location')
    assert.equal(recorded.packages[0].ios.product, 'GeeknativeLocation')
    assert.equal(recorded.packages[0].android.coordinate, 'dev.geeknative:location:0.1.0')
    const packagePath = path.relative(root, LOCATION).split(path.sep).join('/')
    assert.equal(recorded.packages[0].local.package, packagePath)
    assert.match(recorded.packages[0].local.sdkCore, /sdk-core$/)

    const app = JSON.parse(readFileSync(path.join(root, 'contracts', 'app.json'), 'utf8'))
    assert.deepEqual(app.sdks, ['location'])

    const cargoPath = posixRelative(LOGIC_CRATE, packagePath)
    const featurePath = posixRelative('core/crates/modules/settings', packagePath)
    const sdkCorePath = posixRelative(LOGIC_SERVICES, recorded.packages[0].local.sdkCore)
    const cargo = readFileSync(path.join(root, 'core', 'crates', 'app', 'Cargo.toml'), 'utf8')
    assert.ok(!cargo.includes('geeknative-sdk-core'))
    assert.ok(cargo.includes(`geeknative-location = { version = "0.1.0", path = "${cargoPath}" }`))
    const feature = readFileSync(path.join(root, 'core', 'crates', 'modules', 'settings', 'Cargo.toml'), 'utf8')
    assert.ok(feature.includes(`geeknative-location = { version = "0.1.0", path = "${featurePath}" }`))
    const services = readFileSync(path.join(root, 'core', 'crates', 'services', 'Cargo.toml'), 'utf8')
    assert.ok(services.includes(`geeknative-sdk-core = { version = "0.1.0", path = "${sdkCorePath}" }`))

    const web = JSON.parse(readFileSync(path.join(root, 'apps', 'web', 'package.json'), 'utf8'))
    assert.match(web.dependencies['@geeknative/location'], /geeknative-location/)

    const gradle = readFileSync(path.join(root, 'apps', 'android', 'geeknative.packages.gradle.kts'), 'utf8')
    assert.match(gradle, /implementation\(project\(":geeknative-location"\)\)/)
    const settings = readFileSync(path.join(root, 'apps', 'android', 'settings.gradle.kts'), 'utf8')
    assert.match(settings, /include\(":geeknative-location"\)/)
    assert.match(settings, /projectDir = file\(/)
    const androidBuild = readFileSync(path.join(root, 'apps', 'android', 'build.gradle.kts'), 'utf8')
    assert.match(androidBuild, /alias\(libs\.plugins\.android\.library\) apply false/)
    const appBuild = readFileSync(path.join(root, 'apps', 'android', 'app', 'build.gradle.kts'), 'utf8')
    assert.match(appBuild, /implementation\(project/)

    const iosPath = posixRelative('apps/ios/GeeknativePackages', `${packagePath}/ios`)
    const swift = readFileSync(path.join(root, 'apps', 'ios', 'GeeknativePackages', 'Package.swift'), 'utf8')
    assert.match(swift, new RegExp(`\\.package\\(name: "geeknative-location", path: "${iosPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\)`))
    assert.match(swift, /product\(name: "GeeknativeLocation", package: "geeknative-location"\)/)
    const exportsSwift = readFileSync(
      path.join(root, 'apps', 'ios', 'GeeknativePackages', 'Sources', 'GeeknativePackages', 'Exports.swift'),
      'utf8',
    )
    assert.match(exportsSwift, /@_exported import GeeknativeLocation/)

    const outputs = generate(root)
    const appSdks = String(outputs.find((output) => output.path.endsWith('AppSdks.swift'))?.content)
    const appSdksKt = String(outputs.find((output) => output.path.endsWith('AppSdks.kt'))?.content)
    const sdksTs = String(outputs.find((output) => output.path.endsWith('generated/sdks.ts'))?.content)
    assert.match(appSdks, /import GeeknativePackages/)
    assert.match(appSdks, /register\("location"\)/)
    assert.match(appSdks, /LocationPlugin\.invoke\(method: method, payloadJson: payloadJson\)/)
    assert.match(appSdksKt, /import dev\.geeknative\.location\.LocationPlugin/)
    assert.match(appSdksKt, /register\("location"\)/)
    assert.match(sdksTs, /import \{ locationPlugin \} from "@geeknative\/location"/)
    assert.match(sdksTs, /register\("location", \(method, payloadJson\) => locationPlugin\(method, payloadJson\)\)/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('add-package links only the apps in contracts/app.json platforms', () => {
  const root = makeProject()
  try {
    const appFile = path.join(root, 'contracts', 'app.json')
    const app = JSON.parse(readFileSync(appFile, 'utf8'))
    app.platforms = ['ios']
    writeFileSync(appFile, `${JSON.stringify(app, null, 2)}\n`)
    rmSync(path.join(root, 'apps', 'android'), { recursive: true, force: true })
    rmSync(path.join(root, 'apps', 'web'), { recursive: true, force: true })

    addPackage(root, LOCATION, { runGen: false, install: false, quiet: true })

    const recorded = JSON.parse(readFileSync(path.join(root, 'contracts', 'packages.json'), 'utf8'))
    assert.equal(recorded.packages[0].npm.name, '@geeknative/location')
    assert.equal(recorded.packages[0].android.coordinate, 'dev.geeknative:location:0.1.0')
    assert.match(readFileSync(path.join(root, 'core', 'crates', 'app', 'Cargo.toml'), 'utf8'), /geeknative-location/)
    assert.match(
      readFileSync(path.join(root, 'apps', 'ios', 'GeeknativePackages', 'Package.swift'), 'utf8'),
      /GeeknativeLocation/,
    )
    assert.equal(existsSync(path.join(root, 'apps', 'android')), false)
    assert.equal(existsSync(path.join(root, 'apps', 'web')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('add-package refuses a package built for a different sdk-core', () => {
  const root = makeProject()
  const dir = mkdtempSync(path.join(os.tmpdir(), 'geeknative-pkg-'))
  try {
    const manifest = JSON.parse(readFileSync(path.join(LOCATION, 'geeknative.module.json'), 'utf8'))
    manifest.rust.sdkCore = '9.9.9'
    writeFileSync(path.join(dir, 'geeknative.module.json'), `${JSON.stringify(manifest)}\n`)
    assert.throws(
      () => addPackage(root, dir, { runGen: false, install: false, quiet: true }),
      /geeknative-sdk-core 9\.9\.9/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

test('add-package registers maps through the same invoke host as the other packages', () => {
  const root = makeProject()
  try {
    addPackage(root, MAPS, { runGen: false, install: false, quiet: true })
    const recorded = JSON.parse(readFileSync(path.join(root, 'contracts', 'packages.json'), 'utf8'))
    assert.equal(recorded.packages[0].id, 'maps')
    assert.equal(recorded.packages[0].rust.crate, 'geeknative-maps')
    assert.equal(recorded.packages[0].kind, undefined)

    const cargo = readFileSync(path.join(root, 'core', 'crates', 'app', 'Cargo.toml'), 'utf8')
    assert.doesNotMatch(cargo, /geeknative-sdk-core = /)
    assert.match(cargo, /geeknative-maps = /)
    assert.match(readFileSync(path.join(root, 'core', 'crates', 'services', 'Cargo.toml'), 'utf8'), /geeknative-sdk-core = /)

    const outputs = generate(root)
    const appSdks = String(outputs.find((output) => output.path.endsWith('AppSdks.swift'))?.content)
    const appSdksKt = String(outputs.find((output) => output.path.endsWith('AppSdks.kt'))?.content)
    const sdksTs = String(outputs.find((output) => output.path.endsWith('generated/sdks.ts'))?.content)
    assert.match(appSdks, /register\("maps"\)/)
    assert.match(appSdks, /MapsPlugin\.invoke\(method: method, payloadJson: payloadJson\)/)
    assert.match(appSdksKt, /import dev\.geeknative\.maps\.MapsPlugin/)
    assert.match(appSdksKt, /register\("maps"\)/)
    assert.match(sdksTs, /import \{ mapsPlugin \} from "@geeknative\/maps"/)
    assert.match(sdksTs, /register\("maps", \(method, payloadJson\) => mapsPlugin\(method, payloadJson\)\)/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a package without a local path keeps registry coordinates', () => {
  const pkg = JSON.parse(readFileSync(path.join(LOCATION, 'geeknative.module.json'), 'utf8'))
  const cargo = stampCargo('[dependencies]\nserde = "1"\n', [pkg])
  assert.doesNotMatch(cargo, /geeknative-sdk-core/)
  assert.match(cargo, /geeknative-location = "0\.1\.0"/)
  assert.doesNotMatch(cargo, /path =/)
  assert.match(stampSdkCore('[dependencies]\nplatform = { path = "../platform" }\n', [pkg]), /geeknative-sdk-core = "0\.1\.0"/)
  const swift = renderPackageSwift([pkg])
  assert.match(swift, /https:\/\/github.com\/GeekyAnts\/geeknative-location/)
  assert.match(swift, /from: "0\.1\.0"/)
  assert.match(renderGradlePackages([pkg]), /implementation\("dev\.geeknative:location:0\.1\.0"\)/)
})
