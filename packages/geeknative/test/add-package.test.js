// @ts-check
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { generate } from '../src/codegen/index.js'
import { addPackage } from '../src/commands/add-package.js'

const LOCATION = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../geeknative-location',
)

const TEMPLATE_CONTRACTS = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../../template/contracts',
)

function makeProject() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'geeknative-add-package-'))
  cpSync(TEMPLATE_CONTRACTS, path.join(root, 'contracts'), { recursive: true })
  mkdirSync(path.join(root, 'logic', 'src'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'ios'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'android'), { recursive: true })
  mkdirSync(path.join(root, 'apps', 'web'), { recursive: true })
  writeFileSync(
    path.join(root, 'logic', 'Cargo.toml'),
    '[package]\nname = "logic"\nversion = "0.1.0"\n\n[dependencies]\nserde = { version = "1", features = ["derive"] }\n',
  )
  writeFileSync(path.join(root, 'logic', 'src', 'lib.rs'), 'pub mod sdk;\n')
  writeFileSync(path.join(root, 'apps', 'web', 'package.json'), `${JSON.stringify({ name: 'web', dependencies: {} }, null, 2)}\n`)
  return root
}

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

    const app = JSON.parse(readFileSync(path.join(root, 'contracts', 'app.json'), 'utf8'))
    assert.deepEqual(app.sdks, ['location'])

    const cargo = readFileSync(path.join(root, 'logic', 'Cargo.toml'), 'utf8')
    assert.match(cargo, /geeknative-sdk-core = "0\.1\.0"/)
    assert.match(cargo, /geeknative-location = "0\.1\.0"/)

    const web = JSON.parse(readFileSync(path.join(root, 'apps', 'web', 'package.json'), 'utf8'))
    assert.match(web.dependencies['@geeknative/location'], /geeknative-location/)

    const gradle = readFileSync(path.join(root, 'apps', 'android', 'geeknative.packages.gradle.kts'), 'utf8')
    assert.match(gradle, /implementation\("dev\.geeknative:location:0\.1\.0"\)/)

    const swift = readFileSync(path.join(root, 'apps', 'ios', 'GeeknativePackages', 'Package.swift'), 'utf8')
    assert.match(swift, /https:\/\/github.com\/GeekyAnts\/geeknative-location/)
    assert.match(swift, /from: "0\.1\.0"/)
    assert.match(swift, /product\(name: "GeeknativeLocation"/)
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
