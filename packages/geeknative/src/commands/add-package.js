// @ts-check
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { readApp } from '../codegen/app.js'
import {
  PACKAGES_CONTRACT,
  hostExportName,
  posixRelative,
  readInstalledPackages,
  validatePackage,
} from '../codegen/packages.js'
import { CliError, log } from '../lib/log.js'
import { hold } from '../lib/progress.js'
import { LOGIC_CARGO, LOGIC_CRATE, LOGIC_DIR, LOGIC_SERVICES, LOGIC_SERVICES_CARGO, LOGIC_WORKSPACE_CARGO } from '../logic/layout.js'
import { BRIDGE_DIR, sdkCoreVersion } from '../logic/manifest.js'
import { capabilityPackageRoots } from '../lib/project.js'
import { gen } from './gen.js'

/**
 * Installs a capability package from a local checkout or npm, writes its
 * registry coordinates, links the apps in contracts/app.json `platforms`, and regenerates AppSdks.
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
  if (!existsSync(path.join(root, LOGIC_WORKSPACE_CARGO))) {
    throw new CliError(`${LOGIC_WORKSPACE_CARGO} is missing. A capability package links into the shared logic crate.`)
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
  const packages = [...installed, recordPackage(root, pkg, resolved.localDir)]

  writeFileSync(path.join(root, PACKAGES_CONTRACT), `${JSON.stringify({ packages }, null, 2)}\n`)
  const appJson = JSON.parse(readFileSync(appFile, 'utf8'))
  const sdks = Array.isArray(appJson.sdks) ? appJson.sdks.filter((id) => id !== pkg.id) : []
  appJson.sdks = [...sdks, pkg.id]
  writeFileSync(appFile, `${JSON.stringify(appJson, null, 2)}\n`)

  for (const dir of featureCargoDirs(root)) {
    const cargoFile = path.join(root, dir, 'Cargo.toml')
    writeFileSync(cargoFile, stampCargo(readFileSync(cargoFile, 'utf8'), packages, dir))
  }
  const servicesCargo = path.join(root, LOGIC_SERVICES_CARGO)
  if (existsSync(servicesCargo)) {
    writeFileSync(servicesCargo, stampSdkCore(readFileSync(servicesCargo, 'utf8'), packages, LOGIC_SERVICES))
  }
  linkPackages(root, packages, app.platforms, { install, quiet })

  if (!quiet) {
    log.ok('package', `${pkg.rust.crate} ${pkg.rust.version} (${pkg.id})`)
    log.detail(`rust ${pkg.rust.crate} = "${pkg.rust.version}", sdk-core ${pkg.rust.sdkCore}`)
    if (app.platforms.includes('web')) log.detail(`npm ${pkg.npm.name}@${pkg.npm.version}`)
    if (app.platforms.includes('ios')) {
      log.detail(`ios ${pkg.ios.url} from ${pkg.ios.from}`)
      for (const row of pkg.permissions?.ios ?? []) log.warn('ios', `${row.key}: ${row.reason}`)
    }
    if (app.platforms.includes('android')) {
      log.detail(`android ${pkg.android.coordinate}`)
      for (const permission of pkg.permissions?.android ?? []) {
        log.warn('android', `Add <uses-permission android:name="${permission}" /> to AndroidManifest.xml`)
      }
    }
    log.detail(`call geeknative_${pkg.id} from a feature crate or ${LOGIC_CRATE}/src/. Web export: ${hostExportName(pkg.id)}`)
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
  const found = listCapabilityPackages().find(
    (pkg) => pkg.crate === spec || pkg.npm === spec || pkg.id === spec || pkg.dir.endsWith(`${path.sep}${spec}`),
  )
  if (found) return { manifest: found.manifest, localDir: found.dir }
  throw new CliError(
    `Could not find capability package "${spec}". Run \`geeknative packages\` for the crates in this checkout, or pass a path to a directory with geeknative.module.json.`,
  )
}

/**
 * Capability packages visible to this CLI, one per directory that has geeknative.module.json.
 * @param {string[]} [roots]
 * @returns {{ id: string, crate: string, npm: string, summary: string, dir: string, manifest: import('../codegen/packages.js').CapabilityPackage }[]}
 */
export function listCapabilityPackages(roots = capabilityPackageRoots()) {
  /** @type {ReturnType<typeof listCapabilityPackages>} */
  const found = []
  for (const root of roots) {
    if (!existsSync(root)) continue
    for (const name of readdirSync(root)) {
      const dir = path.join(root, name)
      if (!existsSync(path.join(dir, 'geeknative.module.json'))) continue
      if (found.some((pkg) => pkg.dir === dir)) continue
      const manifest = readManifest(dir)
      found.push({
        id: manifest.id,
        crate: manifest.rust.crate,
        npm: manifest.npm.name,
        summary: readmeSummary(dir),
        dir,
        manifest,
      })
    }
  }
  found.sort((a, b) => a.id.localeCompare(b.id))
  return found
}

/** One line per package: id, crate, and the README's first sentence. @param {ReturnType<typeof listCapabilityPackages>} packages */
export function formatPackageList(packages) {
  if (packages.length === 0) return 'No capability packages found in this checkout.\n'
  const idWidth = Math.max(...packages.map((pkg) => pkg.id.length))
  const crateWidth = Math.max(...packages.map((pkg) => pkg.crate.length))
  return `${packages
    .map((pkg) => `${pkg.id.padEnd(idWidth)}  ${pkg.crate.padEnd(crateWidth)}  ${pkg.summary}`)
    .join('\n')}\n`
}

/** @param {string} dir */
function readmeSummary(dir) {
  const file = path.join(dir, 'README.md')
  if (!existsSync(file)) return ''
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const text = line.trim()
    if (!text || text.startsWith('#') || text.startsWith('```')) continue
    const sentence = text.match(/^.*?[.!?](?:\s|$)/)
    return sentence ? sentence[0].trim() : text
  }
  return ''
}

/** @param {string} dir */
function readManifest(dir) {
  const raw = JSON.parse(readFileSync(path.join(dir, 'geeknative.module.json'), 'utf8'))
  return validatePackage(raw)
}

/**
 * @param {string} root
 * @param {import('../codegen/packages.js').CapabilityPackage} pkg
 * @param {string | null} localDir
 */
function recordPackage(root, pkg, localDir) {
  if (!localDir) return pkg
  return {
    ...pkg,
    local: {
      package: appRelative(root, localDir),
      sdkCore: appRelative(root, path.join(BRIDGE_DIR, 'sdk-core')),
    },
  }
}

/** @param {string} root @param {string} abs */
function appRelative(root, abs) {
  const rel = path.relative(root, abs)
  return (rel || '.').split(path.sep).join('/')
}

/**
 * Writes npm, Gradle, and Swift links for the given apps. Cargo and contracts/packages.json stay with the caller.
 * An empty package list is a no-op, so a project with no packages keeps the starter Gradle and Swift files.
 * @param {string} root
 * @param {import('../codegen/packages.js').CapabilityPackage[]} packages
 * @param {import('../codegen/app.js').PlatformId[]} platforms
 * @param {{ install?: boolean, quiet?: boolean }} [options]
 */
export function linkPackages(root, packages, platforms, { install = true, quiet = false } = {}) {
  if (!packages.length) return

  if (platforms.includes('web')) {
    const webFile = path.join(root, 'apps', 'web', 'package.json')
    if (!existsSync(webFile)) {
      throw new CliError('apps/web/package.json is missing. web is in contracts/app.json platforms.')
    }
    const web = JSON.parse(readFileSync(webFile, 'utf8'))
    web.dependencies = web.dependencies ?? {}
    for (const item of packages) web.dependencies[item.npm.name] = npmSpec(root, item)
    writeFileSync(webFile, `${JSON.stringify(web, null, 2)}\n`)
    if (install) npmInstall(root, quiet)
  }

  if (platforms.includes('android')) {
    const android = path.join(root, 'apps', 'android')
    if (!existsSync(android)) {
      throw new CliError('apps/android is missing. android is in contracts/app.json platforms.')
    }
    writeFileSync(path.join(android, 'geeknative.packages.gradle.kts'), renderGradlePackages(packages))
    writeGradleSettings(root, packages)
    linkAndroidLibraryPlugin(root, packages)
    linkAndroidPackageReader(root)
  }

  if (platforms.includes('ios')) {
    const ios = path.join(root, 'apps', 'ios')
    if (!existsSync(ios)) {
      throw new CliError('apps/ios is missing. ios is in contracts/app.json platforms.')
    }
    const dir = path.join(ios, 'GeeknativePackages')
    mkdirSync(path.join(dir, 'Sources', 'GeeknativePackages'), { recursive: true })
    writeFileSync(path.join(dir, 'Package.swift'), renderPackageSwift(packages))
    writeFileSync(path.join(dir, 'Sources', 'GeeknativePackages', 'Exports.swift'), renderPackageExports(packages))
    if (packages.some((item) => item.id === 'widgets')) {
      mkdirSync(path.join(dir, 'Sources', 'GeeknativeWidgetsKit'), { recursive: true })
      writeFileSync(path.join(dir, 'Sources', 'GeeknativeWidgetsKit', 'Exports.swift'), '@_exported import GeeknativeWidgets\n')
    }
  }
}

/**
 * @param {string} root
 * @param {import('../codegen/packages.js').CapabilityPackage} pkg
 */
function npmSpec(root, pkg) {
  if (!pkg.local?.package) return pkg.npm.version
  const abs = path.resolve(root, pkg.local.package)
  return `file:${path.relative(path.join(root, 'apps', 'web'), abs)}`
}

/** App crate and every feature crate. @param {string} root */
function featureCargoDirs(root) {
  /** @type {string[]} */
  const dirs = []
  if (existsSync(path.join(root, LOGIC_CARGO))) dirs.push(LOGIC_CRATE)
  const modules = path.join(root, LOGIC_DIR, 'crates', 'modules')
  if (!existsSync(modules)) return dirs
  for (const name of readdirSync(modules).sort()) {
    const dir = `${LOGIC_DIR}/crates/modules/${name}`
    if (existsSync(path.join(root, dir, 'Cargo.toml'))) dirs.push(dir)
  }
  return dirs
}

/**
 * Capability crates for the app crate and each feature crate. sdk-core stays on services.
 * @param {string} text
 * @param {import('../codegen/packages.js').CapabilityPackage[]} packages
 * @param {string} [from] directory the path is relative to
 */
export function stampCargo(text, packages, from = LOGIC_CRATE) {
  const kept = text.split('\n').filter((line) => {
    const trimmed = line.trim()
    if (trimmed.includes('../.geeknative/sdks/')) return false
    const name = trimmed.split('=')[0]?.trim() ?? ''
    return !(name.startsWith('geeknative-') && !name.includes(' ') && !name.includes('/'))
  })
  let next = kept.join('\n')
  if (!packages.length) return next.endsWith('\n') ? next : `${next}\n`
  const deps = packages.map((pkg) => cargoDep(
    pkg.rust.crate,
    pkg.rust.version,
    pkg.local?.package ? posixRelative(from, pkg.local.package) : null,
  ))
  if (next.includes('[dependencies]\n')) {
    next = next.replace('[dependencies]\n', `[dependencies]\n${deps.join('\n')}\n`)
  } else {
    next = `${next.trimEnd()}\n\n[dependencies]\n${deps.join('\n')}\n`
  }
  return next.endsWith('\n') ? next : `${next}\n`
}

/**
 * geeknative-sdk-core on the services crate.
 * @param {string} text
 * @param {import('../codegen/packages.js').CapabilityPackage[]} packages
 * @param {string} [from]
 */
export function stampSdkCore(text, packages, from = LOGIC_SERVICES) {
  const kept = text.split('\n').filter((line) => {
    const name = line.trim().split('=')[0]?.trim() ?? ''
    return name !== 'geeknative-sdk-core'
  })
  let next = kept.join('\n')
  if (!packages.length) return next.endsWith('\n') ? next : `${next}\n`
  const sdkCorePath = packages.find((pkg) => pkg.local?.sdkCore)?.local?.sdkCore
  const line = cargoDep(
    'geeknative-sdk-core',
    packages[0].rust.sdkCore,
    sdkCorePath ? posixRelative(from, sdkCorePath) : null,
  )
  if (next.includes('[dependencies]\n')) {
    next = next.replace('[dependencies]\n', `[dependencies]\n${line}\n`)
  } else {
    next = `${next.trimEnd()}\n\n[dependencies]\n${line}\n`
  }
  return next.endsWith('\n') ? next : `${next}\n`
}

/**
 * @param {string} name
 * @param {string} version
 * @param {string | null} relPath path relative to the manifest's directory
 */
function cargoDep(name, version, relPath) {
  if (!relPath) return `${name} = "${version}"`
  return `${name} = { version = "${version}", path = "${relPath}" }`
}

/** @param {import('../codegen/packages.js').CapabilityPackage[]} packages */
export function renderPackageSwift(packages) {
  const dependencies = packages
    .map((pkg) => {
      if (pkg.local?.package) {
        const rel = posixRelative('apps/ios/GeeknativePackages', `${pkg.local.package}/ios`)
        return `        .package(name: ${JSON.stringify(pkg.rust.crate)}, path: ${JSON.stringify(rel)}),`
      }
      return `        .package(url: ${JSON.stringify(pkg.ios.url)}, from: ${JSON.stringify(pkg.ios.from)}),`
    })
    .join('\n')
  const products = packages
    .map((pkg) => {
      const packageName = pkg.local?.package ? pkg.rust.crate : spmName(pkg.ios.url)
      return `                .product(name: ${JSON.stringify(pkg.ios.product)}, package: ${JSON.stringify(packageName)}),`
    })
    .join('\n')
  const widgetsPkg = packages.find((pkg) => pkg.id === 'widgets')
  const widgetsPackageName = widgetsPkg ? (widgetsPkg.local?.package ? widgetsPkg.rust.crate : spmName(widgetsPkg.ios.url)) : null
  const extraProduct = widgetsPkg ? `\n        .library(name: "GeeknativeWidgetsKit", targets: ["GeeknativeWidgetsKit"]),` : ''
  const extraTarget = widgetsPkg
    ? `\n        .target(\n            name: "GeeknativeWidgetsKit",\n            dependencies: [\n                .product(name: ${JSON.stringify(widgetsPkg.ios.product)}, package: ${JSON.stringify(widgetsPackageName)}),\n            ]\n        ),`
    : ''
  return `// swift-tools-version: 5.9
import PackageDescription

// Rewritten by \`geeknative add-package\`. The Xcode project links this local package once.
let package = Package(
    name: "GeeknativePackages",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativePackages", targets: ["GeeknativePackages"]),${extraProduct}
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
        ),${extraTarget}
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
  const lines = packages.map((pkg) => (
    pkg.local?.package
      ? `    implementation(project(":${pkg.rust.crate}"))`
      : `    implementation("${pkg.android.coordinate}")`
  ))
  return `// Installed geeknative packages. \`geeknative add-package\` rewrites this file.
dependencies {
${lines.join('\n')}
}
`
}

const GRADLE_PACKAGES_BEGIN = '// geeknative-packages:begin'
const GRADLE_PACKAGES_END = '// geeknative-packages:end'

const ANDROID_PACKAGE_READER = `val geeknativePackageLines = rootProject.file("geeknative.packages.gradle.kts").readLines().map { it.trim() }`

const ANDROID_PACKAGE_APPLY = `    geeknativePackageLines.forEach { line ->
        Regex("""implementation\\("([^"]+)"\\)""").find(line)?.let { implementation(it.groupValues[1]) }
        Regex("""implementation\\(project\\("([^"]+)"\\)\\)""").find(line)?.let { implementation(project(it.groupValues[1])) }
    }`

/**
 * @param {string} root
 * @param {import('../codegen/packages.js').CapabilityPackage[]} packages
 */
function writeGradleSettings(root, packages) {
  const file = path.join(root, 'apps', 'android', 'settings.gradle.kts')
  if (!existsSync(file)) return
  const includes = packages
    .filter((pkg) => pkg.local?.package)
    .map((pkg) => {
      const rel = posixRelative('apps/android', `${pkg.local?.package}/android`)
      return `include(":${pkg.rust.crate}")\nproject(":${pkg.rust.crate}").projectDir = file(${JSON.stringify(rel)})`
    })
    .join('\n')
  const block = `${GRADLE_PACKAGES_BEGIN}\n${includes}${includes ? '\n' : ''}${GRADLE_PACKAGES_END}`
  const text = readFileSync(file, 'utf8')
  const begin = text.indexOf(GRADLE_PACKAGES_BEGIN)
  const end = text.indexOf(GRADLE_PACKAGES_END)
  if (begin !== -1 && end !== -1 && end > begin) {
    writeFileSync(file, `${text.slice(0, begin)}${block}${text.slice(end + GRADLE_PACKAGES_END.length)}`)
    return
  }
  const suffix = text.endsWith('\n') ? '' : '\n'
  writeFileSync(file, `${text}${suffix}\n${block}\n`)
}

/**
 * @param {string} root
 * @param {import('../codegen/packages.js').CapabilityPackage[]} packages
 */
function linkAndroidLibraryPlugin(root, packages) {
  if (!packages.some((pkg) => pkg.local?.package)) return
  const catalog = path.join(root, 'apps', 'android', 'gradle', 'libs.versions.toml')
  if (existsSync(catalog)) {
    const text = readFileSync(catalog, 'utf8')
    if (!text.includes('android-library')) {
      writeFileSync(catalog, text.replace(
        'android-application = { id = "com.android.application", version.ref = "agp" }\n',
        'android-application = { id = "com.android.application", version.ref = "agp" }\nandroid-library = { id = "com.android.library", version.ref = "agp" }\n',
      ))
    }
  }
  const build = path.join(root, 'apps', 'android', 'build.gradle.kts')
  if (existsSync(build)) {
    const text = readFileSync(build, 'utf8')
    if (!text.includes('android.library') && text.includes('alias(libs.plugins.android.application) apply false')) {
      writeFileSync(build, text.replace(
        'alias(libs.plugins.android.application) apply false\n',
        'alias(libs.plugins.android.application) apply false\n    alias(libs.plugins.android.library) apply false\n',
      ))
    }
  }
}

/** Teaches an existing app module to read both Maven coordinates and local project dependencies. @param {string} root */
function linkAndroidPackageReader(root) {
  const file = path.join(root, 'apps', 'android', 'app', 'build.gradle.kts')
  if (!existsSync(file)) return
  const text = readFileSync(file, 'utf8')
  if (!text.includes('geeknativePackageCoordinates')) return
  const next = text
    .replace(
      `val geeknativePackageCoordinates = rootProject.file("geeknative.packages.gradle.kts")
    .readLines()
    .mapNotNull { line -> Regex("""implementation\\("([^"]+)"\\)""").find(line.trim())?.groupValues?.get(1) }`,
      ANDROID_PACKAGE_READER,
    )
    .replace(
      'geeknativePackageCoordinates.forEach { implementation(it) }',
      ANDROID_PACKAGE_APPLY.trim(),
    )
  if (next !== text) writeFileSync(file, next)
}

/** @param {string} url */
function spmName(url) {
  const base = url.replace(/\.git$/, '').split('/').pop()
  if (!base) throw new CliError(`Swift package URL "${url}" has no repository name.`)
  return base
}

/** @param {string} root @param {boolean} quiet */
function npmInstall(root, quiet) {
  const first = !existsSync(path.join(root, 'node_modules'))
  log.step('install', `npm install…${first ? ' (first install: allow a minute)' : ''}`)
  const pulse = hold('npm install')
  try {
    const result = spawnSync('npm', ['install', '--no-fund', '--no-audit'], {
      cwd: root,
      encoding: 'utf8',
      stdio: quiet ? 'pipe' : 'inherit',
    })
    if (result.status !== 0) {
      throw new CliError(result.stderr?.trim() || 'npm install failed after adding the package.')
    }
  } finally {
    pulse.stop()
  }
  log.ok('install', 'dependencies installed')
}
