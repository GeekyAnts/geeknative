// @ts-check
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  collectWebTestFiles,
  discoverCapabilityPackages,
  mergePackageResolved,
  parseSwiftPackageManifest,
  parseTargets,
  prepareAndroidUmbrella,
  prepareIosUmbrella,
} from './test-packages.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('discovers every capability package in packages/ without dropping any web or iOS test target', () => {
  const packages = discoverCapabilityPackages(REPO_ROOT)
  assert.ok(packages.length >= 31, `expected at least 31 capability packages, found ${packages.length}`)
  assert.ok(packages.some((pkg) => pkg.name === 'geeknative-contacts'))
  assert.ok(packages.some((pkg) => pkg.name === 'geeknative-localization'))
  assert.ok(packages.some((pkg) => pkg.name === 'geeknative-sensors'))

  const webTests = collectWebTestFiles(packages)
  assert.ok(webTests.length >= packages.length)
})

test('prepares a valid iOS and Android umbrella harness for all repo capability packages', () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'geeknative-pkg-harness-'))
  try {
    const packages = discoverCapabilityPackages(REPO_ROOT)
    const iosDir = path.join(tmp, 'ios')
    const ios = prepareIosUmbrella(REPO_ROOT, packages, iosDir)
    assert.equal(ios.testTargetCount, packages.length)

    const swiftManifest = readFileSync(path.join(iosDir, 'Package.swift'), 'utf8')
    assert.match(swiftManifest, /name: "geeknative-capability-tests"/)
    assert.match(swiftManifest, /\.linkedFramework\("EventKit"\)/)
    assert.match(swiftManifest, /\.linkedLibrary\("sqlite3"\)/)
    assert.ok(lstatSync(path.join(iosDir, 'Sources', 'GeeknativeCalendar')).isSymbolicLink())
    assert.ok(lstatSync(path.join(iosDir, 'Tests', 'GeeknativeCalendarTests')).isSymbolicLink())

    const androidDir = path.join(tmp, 'android')
    const android = prepareAndroidUmbrella(REPO_ROOT, packages, androidDir)
    assert.equal(android.projectCount, packages.length)
    const settings = readFileSync(path.join(androidDir, 'settings.gradle.kts'), 'utf8')
    assert.match(settings, /include\(":geeknative-maps"\)/)
    assert.match(settings, /include\(":geeknative-contacts"\)/)
    const props = readFileSync(path.join(androidDir, 'gradle.properties'), 'utf8')
    assert.match(props, /org\.gradle\.jvmargs=-Xmx4g -Dfile\.encoding=UTF-8/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('parses external SwiftPM dependencies and merges Package.resolved pins deterministically', () => {
  const parsed = parseSwiftPackageManifest(`// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-analytics",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeAnalytics", targets: ["GeeknativeAnalytics"]),
    ],
    dependencies: [
        .package(url: "https://github.com/firebase/firebase-ios-sdk", from: "12.0.0"),
    ],
    targets: [
        .target(
            name: "GeeknativeAnalytics",
            dependencies: [
                .product(name: "FirebaseAnalytics", package: "firebase-ios-sdk"),
            ]
        ),
        .testTarget(name: "GeeknativeAnalyticsTests", dependencies: ["GeeknativeAnalytics"]),
    ]
)
`)
  assert.equal(parsed.dependencies.length, 1)
  assert.match(parsed.dependencies[0], /firebase-ios-sdk/)
  assert.equal(parsed.targets.length, 2)

  const tmp = mkdtempSync(path.join(os.tmpdir(), 'geeknative-pins-'))
  try {
    const pkgA = path.join(tmp, 'pkg-a')
    mkdirSync(path.join(pkgA, 'ios'), { recursive: true })
    writeFileSync(
      path.join(pkgA, 'ios', 'Package.resolved'),
      JSON.stringify({
        pins: [
          {
            identity: 'firebase-ios-sdk',
            kind: 'remoteSourceControl',
            location: 'https://github.com/firebase/firebase-ios-sdk',
            state: { revision: 'abc123', version: '12.19.3' },
          },
        ],
        version: 2,
      }),
    )
    const merged = mergePackageResolved([{ name: 'pkg-a', id: 'a', dir: pkgA }])
    assert.ok(merged)
    assert.equal(merged.version, 2)
    assert.equal(merged.pins.length, 1)
    assert.equal(merged.pins[0].identity, 'firebase-ios-sdk')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('parseTargets defaults to all four platforms and rejects unknown names', () => {
  assert.deepEqual(parseTargets([]), ['rust', 'web', 'android', 'ios'])
  assert.deepEqual(parseTargets(['web', 'ios']), ['web', 'ios'])
  assert.throws(() => parseTargets(['desktop']), /Unknown target "desktop"/)
})
