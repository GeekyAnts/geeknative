#!/usr/bin/env node
// @ts-check
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findAndroidSdk } from '../packages/geeknative/src/lib/toolchains.js'
import { pickSimulator, XCODE_AGENT_SETTINGS } from '../packages/geeknative/src/lib/toolchains.js'
import { writeIfChanged } from '../packages/geeknative/src/lib/fsutil.js'
import { cargoEnv, logicToolDir } from '../packages/geeknative/src/logic/build.js'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VALID_TARGETS = /** @type {const} */ (['rust', 'web', 'android', 'ios'])

/**
 * @typedef {'rust' | 'web' | 'android' | 'ios'} Target
 * @typedef {{
 *   name: string,
 *   id: string,
 *   dir: string,
 * }} CapabilityPackage
 */

/**
 * Discovers every capability package (`packages/<name>/geeknative.module.json`) in deterministic order.
 * @param {string} [repoRoot]
 * @returns {CapabilityPackage[]}
 */
export function discoverCapabilityPackages(repoRoot = REPO_ROOT) {
  const packagesDir = path.join(repoRoot, 'packages')
  if (!existsSync(packagesDir)) {
    throw new Error(`packages/ directory not found at ${packagesDir}`)
  }
  /** @type {CapabilityPackage[]} */
  const found = []
  const entries = readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))

  for (const entry of entries) {
    const dir = path.join(packagesDir, entry.name)
    const manifestFile = path.join(dir, 'geeknative.module.json')
    if (!existsSync(manifestFile)) continue
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'))
    found.push({
      name: entry.name,
      id: String(manifest.id ?? entry.name),
      dir,
    })
  }
  if (!found.length) {
    throw new Error(`No capability packages with geeknative.module.json found in ${packagesDir}`)
  }
  return found
}

/**
 * Collects all web test files across every capability package, failing if any package has none.
 * @param {CapabilityPackage[]} packages
 * @returns {string[]}
 */
export function collectWebTestFiles(packages) {
  /** @type {string[]} */
  const allFiles = []
  for (const pkg of packages) {
    const testDir = path.join(pkg.dir, 'test')
    const pkgTests = listJsTestFiles(testDir)
    if (!pkgTests.length) {
      throw new Error(`Capability package ${pkg.name} has no web test files under ${testDir}`)
    }
    allFiles.push(...pkgTests)
  }
  return allFiles
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function listJsTestFiles(dir) {
  if (!existsSync(dir)) return []
  /** @type {string[]} */
  const files = []
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...listJsTestFiles(full))
    else if (/\.(?:m|c)?js$/.test(entry.name)) files.push(full)
  }
  return files
}

/**
 * Extracts balanced Swift array literal `[...]` following `<label>:` at top level of `body`.
 * @param {string} body
 * @param {string} label
 * @returns {string | null}
 */
function extractTopLevelArray(body, label) {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '/' && body[i + 1] === '/') {
      while (i < body.length && body[i] !== '\n') i++
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++
      continue
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (depth === 0) {
      const rest = body.slice(i)
      const match = rest.match(new RegExp(`^${label}\\s*:\\s*\\[`))
      if (!match) continue
      const openIdx = i + match[0].length - 1
      return sliceBalanced(body, openIdx, '[', ']')
    }
  }
  return null
}

/**
 * @param {string} text
 * @param {number} openIdx
 * @param {string} openChar
 * @param {string} closeChar
 * @returns {string}
 */
function sliceBalanced(text, openIdx, openChar, closeChar) {
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === openChar) depth++
    else if (ch === closeChar) {
      depth--
      if (depth === 0) return text.slice(openIdx + 1, i)
    }
  }
  throw new Error(`Unbalanced ${openChar}...${closeChar} in Swift manifest`)
}

/**
 * Splits a comma-separated Swift array interior into top-level expressions.
 * @param {string | null} inner
 * @returns {string[]}
 */
function splitTopLevelItems(inner) {
  if (!inner) return []
  /** @type {string[]} */
  const items = []
  let depth = 0
  let inString = false
  let escaped = false
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '/' && inner[i + 1] === '/') {
      while (i < inner.length && inner[i] !== '\n') i++
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      const piece = inner.slice(start, i).trim()
      if (piece) items.push(piece)
      start = i + 1
    }
  }
  const tail = inner.slice(start).trim()
  if (tail) items.push(tail)
  return items
}

/**
 * Parses a capability package's `ios/Package.swift` manifest into products, external dependencies, and targets.
 * @param {string} source
 * @param {string} [label]
 */
export function parseSwiftPackageManifest(source, label = 'Package.swift') {
  const toolsMatch = source.match(/^\/\/\s*swift-tools-version:\s*([0-9.]+)/m)
  const toolsVersion = toolsMatch ? toolsMatch[1] : '5.9'
  const iosMatch = source.match(/\.iOS\(\.v(\d+)\)/)
  const iosMajor = iosMatch ? Number(iosMatch[1]) : 17

  const pkgMatch = source.match(/\bPackage\s*\(/)
  if (!pkgMatch || pkgMatch.index === undefined) {
    throw new Error(`Could not find Package(...) in ${label}`)
  }
  const openParen = pkgMatch.index + pkgMatch[0].length - 1
  const body = sliceBalanced(source, openParen, '(', ')')

  const products = splitTopLevelItems(extractTopLevelArray(body, 'products'))
  const dependencies = splitTopLevelItems(extractTopLevelArray(body, 'dependencies'))
  const rawTargets = splitTopLevelItems(extractTopLevelArray(body, 'targets'))

  const targets = rawTargets.map((raw) => {
    const kindMatch = raw.match(/^\.(target|testTarget)\s*\(/)
    if (!kindMatch) throw new Error(`Unsupported target declaration in ${label}: ${raw}`)
    const kind = /** @type {'target' | 'testTarget'} */ (kindMatch[1])
    const nameMatch = raw.match(/\bname\s*:\s*"([^"]+)"/)
    if (!nameMatch) throw new Error(`Target missing name in ${label}: ${raw}`)
    const pathMatch = raw.match(/\bpath\s*:\s*"([^"]+)"/)
    return {
      kind,
      name: nameMatch[1],
      customPath: pathMatch ? pathMatch[1] : null,
      raw,
    }
  })

  if (!targets.some((t) => t.kind === 'testTarget')) {
    throw new Error(`No .testTarget(...) found in ${label}`)
  }

  return { toolsVersion, iosMajor, products, dependencies, targets }
}

/**
 * Merges SwiftPM `Package.resolved` pins across capability packages into a v2 resolved document.
 * @param {CapabilityPackage[]} packages
 */
export function mergePackageResolved(packages) {
  /** @type {Map<string, any>} */
  const byIdentity = new Map()
  for (const pkg of packages) {
    const resolvedFile = path.join(pkg.dir, 'ios', 'Package.resolved')
    if (!existsSync(resolvedFile)) continue
    const parsed = JSON.parse(readFileSync(resolvedFile, 'utf8'))
    const pins = Array.isArray(parsed.pins)
      ? parsed.pins
      : Array.isArray(parsed.object?.pins)
        ? parsed.object.pins
        : []
    for (const pin of pins) {
      const identity = String(pin.identity ?? pin.package ?? '').toLowerCase()
      if (!identity) continue
      const existing = byIdentity.get(identity)
      if (existing && existing.state?.revision !== pin.state?.revision) {
        throw new Error(
          `Conflicting SwiftPM pin for "${identity}": ${existing.state?.revision} vs ${pin.state?.revision} (in ${pkg.name})`,
        )
      }
      byIdentity.set(identity, pin)
    }
  }
  if (!byIdentity.size) return null
  const pins = [...byIdentity.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, pin]) => pin)
  return { pins, version: 2 }
}

/**
 * Generates an umbrella Swift package at `outDir` that symlinks every capability package's
 * Sources and Tests directories so a single `xcodebuild test` compiles and tests all of them.
 * @param {string} repoRoot
 * @param {CapabilityPackage[]} packages
 * @param {string} [outDir]
 */
export function prepareIosUmbrella(
  repoRoot,
  packages,
  outDir = path.join(repoRoot, '.geeknative', 'capability-tests', 'ios'),
) {
  let maxIosMajor = 17
  let toolsVersion = '5.9'
  /** @type {string[]} */
  const products = []
  /** @type {Map<string, string>} */
  const dependencies = new Map()
  /** @type {string[]} */
  const targetDecls = []
  /** @type {{ linkPath: string, sourceDir: string }[]} */
  const symlinks = []
  /** @type {Set<string>} */
  const seenTargets = new Set()

  const sourcesRoot = path.join(outDir, 'Sources')
  const testsRoot = path.join(outDir, 'Tests')

  for (const pkg of packages) {
    const manifestPath = path.join(pkg.dir, 'ios', 'Package.swift')
    if (!existsSync(manifestPath)) {
      throw new Error(`Capability package ${pkg.name} is missing ios/Package.swift`)
    }
    const parsed = parseSwiftPackageManifest(readFileSync(manifestPath, 'utf8'), `${pkg.name}/ios/Package.swift`)
    if (compareDotted(parsed.toolsVersion, toolsVersion) > 0) toolsVersion = parsed.toolsVersion
    if (parsed.iosMajor > maxIosMajor) maxIosMajor = parsed.iosMajor
    products.push(...parsed.products)

    for (const dep of parsed.dependencies) {
      const normalized = dep.replace(/\s+/g, ' ').trim()
      if (!dependencies.has(normalized)) dependencies.set(normalized, dep)
    }

    for (const target of parsed.targets) {
      if (seenTargets.has(target.name)) {
        throw new Error(`Duplicate Swift target "${target.name}" in ${pkg.name}`)
      }
      seenTargets.add(target.name)
      // Normalize any custom `path:` away since we symlink directly at Sources/<name> or Tests/<name>.
      const cleanedRaw = target.customPath
        ? target.raw.replace(/\s*,\s*path\s*:\s*"[^"]+"/, '')
        : target.raw
      targetDecls.push(cleanedRaw)

      const relWithinPkg = target.customPath ?? (target.kind === 'testTarget' ? `Tests/${target.name}` : `Sources/${target.name}`)
      const sourceDir = path.join(pkg.dir, 'ios', relWithinPkg)
      if (!existsSync(sourceDir)) {
        throw new Error(`Missing Swift target directory ${sourceDir} for ${pkg.name}`)
      }
      const linkParent = target.kind === 'testTarget' ? testsRoot : sourcesRoot
      symlinks.push({ linkPath: path.join(linkParent, target.name), sourceDir })
    }
  }

  rmSync(sourcesRoot, { recursive: true, force: true })
  rmSync(testsRoot, { recursive: true, force: true })
  mkdirSync(sourcesRoot, { recursive: true })
  mkdirSync(testsRoot, { recursive: true })

  for (const { linkPath, sourceDir } of symlinks) {
    const relTarget = path.relative(path.dirname(linkPath), sourceDir)
    symlinkSync(relTarget, linkPath, 'dir')
  }

  const indentBlock = (/** @type {string[]} */ items) =>
    items
      .map((item) =>
        item
          .split('\n')
          .map((line, idx) => (idx === 0 ? `        ${line.trim()}` : `    ${line}`))
          .join('\n') + ',',
      )
      .join('\n')

  const depsSection = dependencies.size
    ? `\n    dependencies: [\n${indentBlock([...dependencies.values()])}\n    ],`
    : ''

  const packageSwift = `// swift-tools-version: ${toolsVersion}
import PackageDescription

let package = Package(
    name: "geeknative-capability-tests",
    platforms: [.iOS(.v${maxIosMajor})],
    products: [
${indentBlock(products)}
    ],${depsSection}
    targets: [
${indentBlock(targetDecls)}
    ]
)
`
  writeIfChanged(path.join(outDir, 'Package.swift'), packageSwift)

  const resolved = mergePackageResolved(packages)
  const resolvedPath = path.join(outDir, 'Package.resolved')
  if (resolved) {
    writeIfChanged(resolvedPath, `${JSON.stringify(resolved, null, 2)}\n`)
  } else if (existsSync(resolvedPath)) {
    rmSync(resolvedPath, { force: true })
  }

  return {
    outDir,
    targetCount: seenTargets.size,
    testTargetCount: symlinks.filter((s) => s.linkPath.startsWith(testsRoot)).length,
  }
}

/**
 * Generates a multi-project Gradle build at `outDir` including all capability Android subprojects.
 * @param {string} repoRoot
 * @param {CapabilityPackage[]} packages
 * @param {string} [outDir]
 */
export function prepareAndroidUmbrella(
  repoRoot,
  packages,
  outDir = path.join(repoRoot, '.geeknative', 'capability-tests', 'android'),
) {
  /** @type {Map<string, string>} */
  const plugins = new Map()

  for (const pkg of packages) {
    const androidDir = path.join(pkg.dir, 'android')
    const buildGradle = path.join(androidDir, 'build.gradle.kts')
    const settingsGradle = path.join(androidDir, 'settings.gradle.kts')
    if (!existsSync(buildGradle) || !existsSync(settingsGradle)) {
      throw new Error(`Capability package ${pkg.name} is missing android/build.gradle.kts or android/settings.gradle.kts`)
    }
    const settingsText = readFileSync(settingsGradle, 'utf8')
    for (const match of settingsText.matchAll(/id\("([^"]+)"\)\s+version\s+"([^"]+)"/g)) {
      const [, id, version] = match
      const prev = plugins.get(id)
      if (prev && prev !== version) {
        throw new Error(`Conflicting Gradle plugin version for ${id}: ${prev} vs ${version} (in ${pkg.name})`)
      }
      plugins.set(id, version)
    }
  }

  mkdirSync(outDir, { recursive: true })

  const templatePropsFile = path.join(repoRoot, 'template', 'apps', 'android', 'gradle.properties')
  const jvmArgsMatch = existsSync(templatePropsFile)
    ? readFileSync(templatePropsFile, 'utf8').match(/^org\.gradle\.jvmargs=(.+)$/m)
    : null
  const jvmArgs = jvmArgsMatch ? jvmArgsMatch[1].trim() : '-Xmx4g -Dfile.encoding=UTF-8'

  const gradleProperties = `org.gradle.jvmargs=${jvmArgs}
org.gradle.caching=true
org.gradle.parallel=true

android.nonTransitiveRClass=true
kotlin.code.style=official
`
  writeIfChanged(path.join(outDir, 'gradle.properties'), gradleProperties)

  const sortedPlugins = [...plugins.entries()].sort(([a], [b]) => a.localeCompare(b))
  const buildGradle = `plugins {\n${sortedPlugins.map(([id, version]) => `    id("${id}") version "${version}" apply false`).join('\n')}\n}\n`
  writeIfChanged(path.join(outDir, 'build.gradle.kts'), buildGradle)

  const includes = packages
    .map((pkg) => {
      const rel = path.relative(outDir, path.join(pkg.dir, 'android')).split(path.sep).join('/')
      return `include(":${pkg.name}")\nproject(":${pkg.name}").projectDir = file("${rel}")`
    })
    .join('\n')

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
    plugins {
${sortedPlugins.map(([id, version]) => `        id("${id}") version "${version}"`).join('\n')}
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.PREFER_SETTINGS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "geeknative-capability-tests"

${includes}
`
  writeIfChanged(path.join(outDir, 'settings.gradle.kts'), settingsGradle)

  const sdk = findAndroidSdk(path.join(repoRoot, 'template'))
  if (sdk) {
    writeIfChanged(path.join(outDir, 'local.properties'), `sdk.dir=${sdk}\n`)
  }

  return { outDir, projectCount: packages.length }
}

/**
 * @param {string} a
 * @param {string} b
 */
function compareDotted(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff) return diff
  }
  return 0
}

/**
 * @param {string} repoRoot
 * @param {CapabilityPackage[]} packages
 */
function runRustTests(repoRoot, packages) {
  const targetDir = process.env.CARGO_TARGET_DIR || logicToolDir('capability-packages')
  mkdirSync(targetDir, { recursive: true })
  const env = { ...cargoEnv(), CARGO_TARGET_DIR: targetDir }
  const started = Date.now()
  console.log(`▸ rust       testing ${packages.length} capability crates (shared target: ${targetDir})…`)
  for (const pkg of packages) {
    const manifestPath = path.join(pkg.dir, 'Cargo.toml')
    if (!existsSync(manifestPath)) {
      throw new Error(`Capability package ${pkg.name} is missing Cargo.toml`)
    }
    const result = spawnSync('cargo', ['test', '--manifest-path', manifestPath, '--quiet'], {
      cwd: repoRoot,
      env,
      stdio: 'inherit',
    })
    if (result.status !== 0) {
      throw new Error(`Rust tests failed in ${pkg.name} (exit ${result.status ?? 1})`)
    }
  }
  const elapsed = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`✔ rust       ${packages.length} capability crates passed (${elapsed}s)`)
}

/**
 * @param {string} repoRoot
 * @param {CapabilityPackage[]} packages
 */
function runWebTests(repoRoot, packages) {
  const testFiles = collectWebTestFiles(packages)
  const started = Date.now()
  console.log(`▸ web        running ${testFiles.length} test files across ${packages.length} capability packages…`)
  const result = spawnSync(process.execPath, ['--test', ...testFiles], {
    cwd: repoRoot,
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    throw new Error(`Web capability tests failed (exit ${result.status ?? 1})`)
  }
  const elapsed = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`✔ web        ${packages.length} capability packages passed (${elapsed}s)`)
}

/**
 * @param {string} repoRoot
 * @param {CapabilityPackage[]} packages
 */
function runAndroidTests(repoRoot, packages) {
  const { outDir, projectCount } = prepareAndroidUmbrella(repoRoot, packages)
  const gradlew = path.join(
    repoRoot,
    'template',
    'apps',
    'android',
    process.platform === 'win32' ? 'gradlew.bat' : 'gradlew',
  )
  const started = Date.now()
  console.log(`▸ android    running testDebugUnitTest across ${projectCount} capability packages in parallel…`)
  const result = spawnSync(
    gradlew,
    ['-p', outDir, 'testDebugUnitTest', '--parallel', '--console=plain', '--warning-mode=summary'],
    {
      cwd: repoRoot,
      stdio: 'inherit',
    },
  )
  if (result.status !== 0) {
    throw new Error(`Android capability unit tests failed (exit ${result.status ?? 1})`)
  }
  const elapsed = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`✔ android    ${projectCount} capability packages passed (${elapsed}s)`)
}

/**
 * @param {string} outDir
 */
function resolveXcodeScheme(outDir) {
  const listed = spawnSync('xcodebuild', ['-list', '-json'], { cwd: outDir, encoding: 'utf8' })
  if (listed.status === 0 && listed.stdout) {
    try {
      const parsed = JSON.parse(listed.stdout)
      const schemes = parsed.workspace?.schemes ?? parsed.project?.schemes ?? []
      if (schemes.includes('geeknative-capability-tests-Package')) return 'geeknative-capability-tests-Package'
      if (schemes.length) return schemes[0]
    } catch {
      // Fall back to default SwiftPM multi-product scheme name.
    }
  }
  return 'geeknative-capability-tests-Package'
}

/**
 * @param {string} repoRoot
 * @param {CapabilityPackage[]} packages
 */
function runIosTests(repoRoot, packages) {
  if (process.platform !== 'darwin') {
    throw new Error('iOS capability tests require macOS with Xcode.')
  }
  const { outDir, testTargetCount } = prepareIosUmbrella(repoRoot, packages)
  const simulator = pickSimulator()
  const destination = simulator
    ? `id=${simulator.udid}`
    : 'platform=iOS Simulator,name=iPhone 17'
  const derivedDataPath = process.env.GEEKNATIVE_IOS_DERIVED_DATA
    || path.join(repoRoot, 'template', 'apps', 'ios', '.build', 'DerivedData')
  mkdirSync(derivedDataPath, { recursive: true })
  const scheme = resolveXcodeScheme(outDir)

  const started = Date.now()
  console.log(
    `▸ ios        testing ${testTargetCount} capability test targets in one xcodebuild run (${simulator ? `${simulator.name}, ${simulator.runtime}` : destination})…`,
  )
  const result = spawnSync(
    'xcodebuild',
    [
      'test',
      '-scheme',
      scheme,
      '-destination',
      destination,
      '-derivedDataPath',
      derivedDataPath,
      '-parallelizeTargets',
      '-parallel-testing-enabled',
      'NO',
      'CODE_SIGNING_ALLOWED=NO',
      ...XCODE_AGENT_SETTINGS,
    ],
    {
      cwd: outDir,
      stdio: 'inherit',
    },
  )
  if (result.status !== 0) {
    throw new Error(`iOS capability tests failed (exit ${result.status ?? 1})`)
  }
  const elapsed = ((Date.now() - started) / 1000).toFixed(1)
  console.log(`✔ ios        ${testTargetCount} capability test targets passed (${elapsed}s)`)
}

/**
 * @param {string[]} argv
 */
export function parseTargets(argv) {
  const requested = argv.length ? argv : [...VALID_TARGETS]
  for (const item of requested) {
    if (!VALID_TARGETS.includes(/** @type {Target} */ (item))) {
      throw new Error(`Unknown target "${item}". Expected one or more of: ${VALID_TARGETS.join(', ')}`)
    }
  }
  return /** @type {Target[]} */ (requested)
}

function main() {
  const targets = parseTargets(process.argv.slice(2))
  const packages = discoverCapabilityPackages(REPO_ROOT)
  for (const target of targets) {
    if (target === 'rust') runRustTests(REPO_ROOT, packages)
    else if (target === 'web') runWebTests(REPO_ROOT, packages)
    else if (target === 'android') runAndroidTests(REPO_ROOT, packages)
    else if (target === 'ios') runIosTests(REPO_ROOT, packages)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
