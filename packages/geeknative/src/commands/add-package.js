// @ts-check
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readApp } from '../codegen/app.js'
import {
  PACKAGES_CONTRACT,
  hostExportName,
  readInstalledPackages,
  validatePackage,
} from '../codegen/packages.js'
import { CliError, log } from '../lib/log.js'
import { sdkCoreVersion } from '../logic/manifest.js'
import { isLocalCheckout, PACKAGE_DIR } from '../lib/project.js'
import { gen } from './gen.js'

/**
 * Installs a capability package from a local checkout or npm, writes its four
 * registry coordinates, and regenerates AppSdks.
 * @param {string} root
 * @param {string | undefined} spec crate name, npm name, or path to a package directory
 * @param {{ runGen?: boolean, install?: boolean, quiet?: boolean }} [options]
 */
export function addPackage(root, spec, { runGen = true, install = true, quiet = false } = {}) {
  if (!spec) throw new CliError('Usage: geeknative add-package <crate>')
  const appFile = path.join(root, 'contracts', 'app.json')
  if (!existsSync(appFile)) throw new CliError('contracts/app.json is missing. Run this inside a geeknative project.')
  const app = readApp(root)
  if (app.logic !== 'shared') {
    throw new CliError('"logic": "native" cannot install a capability package. Switch with `geeknative logic shared` first.')
  }
  if (!existsSync(path.join(root, 'logic', 'Cargo.toml'))) {
    throw new CliError('logic/Cargo.toml is missing. A capability package links into the shared logic crate.')
  }

  const resolved = resolvePackage(spec)
  const pkg = resolved.manifest
  const core = sdkCoreVersion()
  if (pkg.rust.sdkCore !== core) {
    throw new CliError(
      `Package "${pkg.id}" needs geeknative-sdk-core ${pkg.rust.sdkCore}, and this geeknative ships ${core}.`,
    )
  }
  const installed = readInstalledPackages(root).filter((item) => item.id !== pkg.id)
  const mismatched = installed.find((item) => item.rust.sdkCore !== pkg.rust.sdkCore)
  if (mismatched) {
    throw new CliError(
      `Package "${pkg.id}" needs geeknative-sdk-core ${pkg.rust.sdkCore}, but "${mismatched.id}" is installed at ${mismatched.rust.sdkCore}.`,
    )
  }
  const packages = [...installed, pkg]

  writeFileSync(path.join(root, PACKAGES_CONTRACT), `${JSON.stringify({ packages }, null, 2)}\n`)
  const appJson = JSON.parse(readFileSync(appFile, 'utf8'))
  const sdks = Array.isArray(appJson.sdks) ? appJson.sdks.filter((id) => id !== pkg.id) : []
  appJson.sdks = [...sdks, pkg.id]
  writeFileSync(appFile, `${JSON.stringify(appJson, null, 2)}\n`)

  const cargoFile = path.join(root, 'logic', 'Cargo.toml')
  writeFileSync(cargoFile, stampCargo(readFileSync(cargoFile, 'utf8'), packages))

  if (existsSync(path.join(root, 'apps', 'web', 'package.json'))) {
    const webFile = path.join(root, 'apps', 'web', 'package.json')
    const web = JSON.parse(readFileSync(webFile, 'utf8'))
    web.dependencies = web.dependencies ?? {}
    web.dependencies[pkg.npm.name] = resolved.localDir
      ? `file:${path.relative(path.dirname(webFile), resolved.localDir)}`
      : pkg.npm.version
    writeFileSync(webFile, `${JSON.stringify(web, null, 2)}\n`)
    if (install) npmInstall(root, quiet)
  }

  if (existsSync(path.join(root, 'apps', 'android'))) {
    writeFileSync(path.join(root, 'apps', 'android', 'geeknative.packages.gradle.kts'), renderGradlePackages(packages))
  }

  if (existsSync(path.join(root, 'apps', 'ios'))) {
    const dir = path.join(root, 'apps', 'ios', 'GeeknativePackages')
    mkdirSync(path.join(dir, 'Sources', 'GeeknativePackages'), { recursive: true })
    writeFileSync(path.join(dir, 'Package.swift'), renderPackageSwift(packages))
    writeFileSync(path.join(dir, 'Sources', 'GeeknativePackages', 'Exports.swift'), renderPackageExports(packages))
  }

  if (!quiet) {
    log.ok('package', `${pkg.rust.crate} ${pkg.rust.version} (${pkg.id})`)
    log.detail(`rust ${pkg.rust.crate} = "${pkg.rust.version}", sdk-core ${pkg.rust.sdkCore}`)
    log.detail(`npm ${pkg.npm.name}@${pkg.npm.version}`)
    log.detail(`ios ${pkg.ios.url} from ${pkg.ios.from}`)
    log.detail(`android ${pkg.android.coordinate}`)
    for (const row of pkg.permissions?.ios ?? []) log.warn('ios', `${row.key}: ${row.reason}`)
    for (const permission of pkg.permissions?.android ?? []) {
      log.warn('android', `Add <uses-permission android:name="${permission}" /> to AndroidManifest.xml`)
    }
    log.detail(`call geeknative_${pkg.id} from logic/src/. Web export: ${hostExportName(pkg.id)}`)
  }

  if (runGen) gen(root, { quiet })
  return pkg
}

/**
 * @param {string} spec
 * @returns {{ manifest: import('../codegen/packages.js').CapabilityPackage, localDir: string | null }}
 */
function resolvePackage(spec) {
  const direct = path.resolve(spec)
  if (existsSync(path.join(direct, 'geeknative.module.json'))) {
    return { manifest: readManifest(direct), localDir: direct }
  }
  if (isLocalCheckout()) {
    const packagesDir = path.resolve(PACKAGE_DIR, '..')
    if (existsSync(packagesDir)) {
      for (const name of readdirSync(packagesDir)) {
        const dir = path.join(packagesDir, name)
        const file = path.join(dir, 'geeknative.module.json')
        if (!existsSync(file)) continue
        const manifest = readManifest(dir)
        if (manifest.rust.crate === spec || manifest.npm.name === spec || manifest.id === spec || name === spec) {
          return { manifest, localDir: dir }
        }
      }
    }
  }
  throw new CliError(
    `Could not find capability package "${spec}". Pass a path to its directory, or the crate name of a package in this checkout.`,
  )
}

/** @param {string} dir */
function readManifest(dir) {
  const raw = JSON.parse(readFileSync(path.join(dir, 'geeknative.module.json'), 'utf8'))
  return validatePackage(raw)
}

/**
 * @param {string} text
 * @param {import('../codegen/packages.js').CapabilityPackage[]} packages
 */
export function stampCargo(text, packages) {
  const kept = text.split('\n').filter((line) => {
    const trimmed = line.trim()
    if (trimmed.includes('../.geeknative/sdks/')) return false
    const name = trimmed.split('=')[0]?.trim() ?? ''
    return !(name.startsWith('geeknative-') && !name.includes(' ') && !name.includes('/'))
  })
  let next = kept.join('\n')
  if (!packages.length) return next.endsWith('\n') ? next : `${next}\n`
  const deps = [
    `geeknative-sdk-core = "${packages[0].rust.sdkCore}"`,
    ...packages.map((pkg) => `${pkg.rust.crate} = "${pkg.rust.version}"`),
  ]
  if (next.includes('[dependencies]\n')) {
    next = next.replace('[dependencies]\n', `[dependencies]\n${deps.join('\n')}\n`)
  } else {
    next = `${next.trimEnd()}\n\n[dependencies]\n${deps.join('\n')}\n`
  }
  return next.endsWith('\n') ? next : `${next}\n`
}

/** @param {import('../codegen/packages.js').CapabilityPackage[]} packages */
export function renderPackageSwift(packages) {
  const dependencies = packages
    .map((pkg) => `        .package(url: ${JSON.stringify(pkg.ios.url)}, from: ${JSON.stringify(pkg.ios.from)}),`)
    .join('\n')
  const products = packages
    .map((pkg) => `                .product(name: ${JSON.stringify(pkg.ios.product)}, package: ${JSON.stringify(spmName(pkg.ios.url))}),`)
    .join('\n')
  return `// swift-tools-version: 5.9
import PackageDescription

// Rewritten by \`geeknative add-package\`. The Xcode project links this local package once.
let package = Package(
    name: "GeeknativePackages",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativePackages", targets: ["GeeknativePackages"]),
    ],
    dependencies: [
${dependencies}
    ],
    targets: [
        .target(
            name: "GeeknativePackages",
            dependencies: [
${products}
            ]
        ),
    ]
)
`
}

/** @param {import('../codegen/packages.js').CapabilityPackage[]} packages */
export function renderPackageExports(packages) {
  if (!packages.length) {
    return `// No capability packages installed. \`geeknative add-package\` rewrites this file.
enum GeeknativePackagesMarker {}
`
  }
  return `${packages.map((pkg) => `@_exported import ${pkg.ios.product}`).join('\n')}\n`
}

/** @param {import('../codegen/packages.js').CapabilityPackage[]} packages */
export function renderGradlePackages(packages) {
  const lines = packages.map((pkg) => `    implementation("${pkg.android.coordinate}")`)
  return `// Installed geeknative packages. \`geeknative add-package\` rewrites this file.
dependencies {
${lines.join('\n')}
}
`
}

/** @param {string} url */
function spmName(url) {
  const base = url.replace(/\.git$/, '').split('/').pop()
  if (!base) throw new CliError(`Swift package URL "${url}" has no repository name.`)
  return base
}

/** @param {string} root @param {boolean} quiet */
function npmInstall(root, quiet) {
  const result = spawnSync('npm', ['install', '--no-fund', '--no-audit'], {
    cwd: root,
    encoding: 'utf8',
    stdio: quiet ? 'pipe' : 'inherit',
  })
  if (result.status !== 0) {
    throw new CliError(result.stderr?.trim() || 'npm install failed after adding the package.')
  }
}
