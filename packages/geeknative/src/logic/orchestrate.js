// @ts-check
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PLATFORM_IDS, readApp } from '../codegen/app.js'
import { readInstalledPackages } from '../codegen/packages.js'
import { walk } from '../lib/fsutil.js'
import { CliError, log } from '../lib/log.js'
import { rel } from '../lib/project.js'
import { createPhaseTimer } from '../lib/timing.js'
import { mobileBindings, webBindings } from './bindings.js'
import { PLATFORMS, buildPlatform, claimTargetDir, hostLibrary, isTargetOwner, nativeTargetsFor, removeProjectTarget, runCargo, targetDir, withTargetLock } from './build.js'
import { checkCoreLayout } from './layout-check.js'
import { IOS_LIBS, LOGIC_CARGO, LOGIC_CRATE, LOGIC_FFI_CARGO, LOGIC_FFI_LIB, LOGIC_GLUE, LOGIC_LIB, LOGIC_LOCK, LOGIC_PLATFORM_RS, LOGIC_SERVICES, LOGIC_SERVICES_RS, LOGIC_UNIFFI, LOGIC_WASM_CARGO, LOGIC_WASM_GLUE, LOGIC_WASM_LIB, LOGIC_WORKSPACE_CARGO, WEB_GLUE_DIR, androidLib, hasLogic } from './layout.js'
import { viewModelOutputs } from '../codegen/viewmodels.js'
import { hashLogicInputs, loadFreshOutputs } from './fingerprint.js'
import { prepareGlue, readLogicSdk, sdkCrateSources, sdkManifest } from './sdk.js'

/**
 * Builds the shared crate and returns binding sources for gen to write or compare.
 * No-ops when the project has no core/Cargo.toml.
 * A plain gen refreshes bindings for every app in contracts/app.json `platforms`.
 * Naming a platform refreshes only that app. The host library is built only when iOS or Android bindings are included. Web glue from an earlier gen stays when this gen does not rebuild web.
 * @param {string} root
 * @param {{ platforms?: string[], quiet?: boolean, check?: boolean, active?: boolean, androidAbi?: string }} [options]
 * @returns {{
 *   sources: { path: string, content: string }[],
 *   binaries: string[],
 *   kept: string[],
 *   timings: import('../lib/timing.js').Phase[],
 *   inputs: string | null,
 *   skipped: boolean,
 *   merge: boolean,
 *   tested: boolean,
 *   scope: import('./fingerprint.js').LogicScope | null,
 * }}
 */
export function orchestrate(root, { platforms = [], quiet = false, check = false, active = false, androidAbi } = {}) {
  for (const platform of platforms) {
    if (!PLATFORMS.includes(/** @type {'ios' | 'android' | 'web'} */ (platform))) {
      throw new CliError(`Unknown gen platform "${platform}". Use: ${PLATFORMS.join(', ')}.`)
    }
  }
  const appFile = path.join(root, 'contracts', 'app.json')
  const projectPlatforms = existsSync(appFile) ? readApp(root).platforms : [...PLATFORM_IDS]
  if (platforms.length && existsSync(appFile)) {
    const missing = platforms.filter((platform) => !projectPlatforms.includes(/** @type {'ios' | 'android' | 'web'} */ (platform)))
    if (missing.length) {
      throw new CliError(`${missing.join(', ')} is not in this project. contracts/app.json platforms: ${projectPlatforms.join(', ')}.`)
    }
  }
  const bound = boundPlatforms(projectPlatforms, platforms)
  const { ios: includeIos, android: includeAndroid, web: includeWeb } = bound
  const mode = logicMode(root)
  if (mode === 'native') return emptyLogic()
  if (!hasLogic(root)) {
    if (mode === 'shared') {
      throw new CliError(`contracts/app.json "logic" is "shared", but ${LOGIC_WORKSPACE_CARGO} is missing. Restore the crate, or set "logic" to "native".`)
    }
    return emptyLogic()
  }
  checkCoreLayout(root)
  if (!quiet) {
    const names = [
      ...(includeIos ? ['ios'] : []),
      ...(includeAndroid ? ['android'] : []),
      ...(includeWeb ? ['web'] : []),
    ]
    log.step('logic', names.length ? names.join(', ') : 'bindings')
  }
  const libFile = path.join(root, LOGIC_LIB)
  const platformFile = path.join(root, LOGIC_PLATFORM_RS)
  const servicesFile = path.join(root, LOGIC_SERVICES_RS)
  const glueFile = path.join(root, LOGIC_GLUE)
  const wasmGlueFile = path.join(root, LOGIC_WASM_GLUE)
  const ffiLibFile = path.join(root, LOGIC_FFI_LIB)
  const wasmLibFile = path.join(root, LOGIC_WASM_LIB)
  const ffiCargoFile = path.join(root, LOGIC_FFI_CARGO)
  const wasmCargoFile = path.join(root, LOGIC_WASM_CARGO)
  const configFile = path.join(root, LOGIC_UNIFFI)
  const cargoFile = path.join(root, LOGIC_CARGO)
  const lockFile = path.join(root, LOGIC_LOCK)
  const sdk = sdkManifest()
  const enabled = existsSync(path.join(root, 'contracts', 'app.json')) ? readApp(root).sdks : []
  const packages = readInstalledPackages(root).filter((pkg) => enabled.includes(pkg.id))
  const vendoredSdks = sdkCrateSources(packages)
  const projectSdk = readLogicSdk(existsSync(cargoFile) ? readFileSync(cargoFile, 'utf8') : '')
  if (check && projectSdk !== sdk.version) {
    throw new CliError(
      `logic SDK mismatch: project is ${projectSdk ?? 'unset'}, this CLI is ${sdk.version}. Run \`make gen\`.`,
    )
  }
  const timer = createPhaseTimer()
  const inputs = hashLogicInputs(root, packages, sdk)
  const iosSlices = platforms.includes('ios') ? nativeTargetsFor('ios', { active }) : []
  const androidAbis = platforms.includes('android') ? nativeTargetsFor('android', { active, androidAbi }) : []
  const scope = {
    ios: includeIos,
    android: includeAndroid,
    web: includeWeb,
    iosDevice: iosSlices.includes('device'),
    iosSimulator: iosSlices.includes('simulator'),
    androidAbis,
  }
  const cached = loadFreshOutputs(root, inputs, scope)
  if (cached) {
    // make check runs the crate tests until this input hash has passed. make gen and make run do not.
    const dir = targetDir(root)
    const needsTest = check && cached.tested !== inputs
    const needsHost = check && includeAndroid && (!existsSync(hostLibrary(root)) || !isTargetOwner(root, dir))
    const partial = cached.missing.ios.length > 0 || cached.missing.android.length > 0
    if (!needsTest && !needsHost && !partial) {
      if (!check) timer.phases.push({ name: 'up to date', ms: 0 })
      return {
        sources: cached.sources,
        binaries: [],
        kept: preservedBindings(root, projectPlatforms, bound, cached.binaries),
        timings: timer.phases,
        inputs,
        skipped: true,
        merge: false,
        tested: false,
        scope,
      }
    }
    /** @type {string[]} */
    const built = []
    let ranTests = false
    try {
      withTargetLock(dir, () => {
        const commitOwner = claimTargetDir(root, dir)
        ranTests = runLogicTests(root, check, cached.tested, inputs, timer)
        if (check && includeAndroid && !existsSync(hostLibrary(root))) {
          timer.time('host', () => runCargo(root, ['build', '-p', 'logic-ffi', '--lib', '--release']))
        }
        if (cached.missing.ios.length) built.push(...buildPlatform(root, 'ios', timer, cached.missing.ios))
        if (cached.missing.android.length) built.push(...buildPlatform(root, 'android', timer, cached.missing.android))
        commitOwner()
      })
    } finally {
      removeProjectTarget(root)
    }
    if (!partial) {
      return {
        sources: cached.sources,
        binaries: [],
        kept: preservedBindings(root, projectPlatforms, bound, cached.binaries),
        timings: timer.phases,
        inputs,
        skipped: true,
        merge: false,
        tested: ranTests,
        scope,
      }
    }
    return {
      sources: cached.sources,
      binaries: built,
      kept: preservedBindings(root, projectPlatforms, bound, cached.binaries),
      timings: timer.phases,
      inputs,
      skipped: false,
      merge: true,
      tested: ranTests,
      scope,
    }
  }
  const previous = check ? new Map([
    [libFile, readFileSync(libFile)],
    [platformFile, existsSync(platformFile) ? readFileSync(platformFile) : null],
    [servicesFile, existsSync(servicesFile) ? readFileSync(servicesFile) : null],
    [glueFile, existsSync(glueFile) ? readFileSync(glueFile) : null],
    [wasmGlueFile, existsSync(wasmGlueFile) ? readFileSync(wasmGlueFile) : null],
    [ffiLibFile, existsSync(ffiLibFile) ? readFileSync(ffiLibFile) : null],
    [wasmLibFile, existsSync(wasmLibFile) ? readFileSync(wasmLibFile) : null],
    [ffiCargoFile, existsSync(ffiCargoFile) ? readFileSync(ffiCargoFile) : null],
    [wasmCargoFile, existsSync(wasmCargoFile) ? readFileSync(wasmCargoFile) : null],
    [configFile, existsSync(configFile) ? readFileSync(configFile) : null],
    [cargoFile, existsSync(cargoFile) ? readFileSync(cargoFile) : null],
    [lockFile, existsSync(lockFile) ? readFileSync(lockFile) : null],
  ]) : null
  try {
    retireGeneratedApi(root)
    for (const item of vendoredSdks) {
      const full = path.join(root, item.path)
      mkdirSync(path.dirname(full), { recursive: true })
      writeFileSync(full, item.content)
    }
    /** @type {{ path: string, content: string }[]} */
    let sources = []
    /** @type {string[]} */
    const binaries = []
    let ranTests = false
    try {
      const dir = targetDir(root)
      withTargetLock(dir, () => {
        const abi = timer.time('prepare', () => prepareGlue(root, packages))
        const viewModels = viewModelOutputs(abi).filter((output) => forBoundPlatform(output.path, bound))
        const bridge = [
          { path: LOGIC_PLATFORM_RS, content: readFileSync(platformFile, 'utf8') },
          { path: LOGIC_SERVICES_RS, content: readFileSync(servicesFile, 'utf8') },
          { path: LOGIC_GLUE, content: readFileSync(glueFile, 'utf8') },
          { path: LOGIC_WASM_GLUE, content: readFileSync(wasmGlueFile, 'utf8') },
          { path: LOGIC_FFI_LIB, content: readFileSync(ffiLibFile, 'utf8') },
          { path: LOGIC_WASM_LIB, content: readFileSync(wasmLibFile, 'utf8') },
          { path: LOGIC_FFI_CARGO, content: readFileSync(ffiCargoFile, 'utf8') },
          { path: LOGIC_WASM_CARGO, content: readFileSync(wasmCargoFile, 'utf8') },
          { path: LOGIC_UNIFFI, content: readFileSync(configFile, 'utf8') },
          { path: LOGIC_CARGO, content: readFileSync(cargoFile, 'utf8') },
        ]
        const commitOwner = claimTargetDir(root, dir)
        ranTests = runLogicTests(root, check, null, inputs, timer)
        /** @type {{ path: string, content: string }[]} */
        let mobile = []
        if (includeIos || includeAndroid) {
          timer.time('host', () => runCargo(root, ['build', '-p', 'logic-ffi', '--lib', '--release']))
          mobile = mobileBindings(root, hostLibrary(root), { kotlin: includeAndroid, swift: includeIos, timer })
        }
        sources = [...bridge, ...mobile, ...viewModels]
        if (includeWeb) {
          const web = webBindings(root, timer)
          sources.push(...web.sources)
          binaries.push(...web.binaries)
        }
        if (iosSlices.length) binaries.push(...buildPlatform(root, 'ios', timer, iosSlices))
        if (androidAbis.length) binaries.push(...buildPlatform(root, 'android', timer, androidAbis))
        commitOwner()
      })
    } finally {
      if (previous) {
        for (const [file, bytes] of previous) {
          if (bytes) writeFileSync(file, bytes)
          else rmSync(file, { force: true })
        }
      }
    }
    const kept = preservedBindings(root, projectPlatforms, bound, [])
    // A named platform leaves the other apps' bindings uncertified when the crate changed.
    // The same input hash merges, so a web run does not drop a still-valid Swift record.
    const mergeSources = !projectPlatforms.every((platform) => bound[platform])
    return { sources, binaries, kept, timings: timer.phases, inputs, skipped: false, merge: mergeSources, tested: ranTests, scope }
  } finally {
    removeProjectTarget(root)
  }
}

/**
 * Runs `cargo test` when this check has not already passed for the input hash.
 * @param {string} root
 * @param {boolean} check
 * @param {string | null} already
 * @param {string} inputs
 * @param {import('../lib/timing.js').PhaseTimer} timer
 * @returns {boolean} true when the tests ran and passed
 */
function runLogicTests(root, check, already, inputs, timer) {
  if (!check || already === inputs) return false
  timer.time('test', () => runCargo(root, ['test', '--workspace', '--exclude', 'logic-wasm']))
  return true
}

/**
 * Libraries from an earlier platform gen. A later plain gen must not delete them.
 * Libs for an app the project does not include are left out so a following gen can remove them.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} projectPlatforms
 */
function existingNativeLibs(root, projectPlatforms) {
  const rels = [
    ...(projectPlatforms.includes('ios') ? Object.values(IOS_LIBS) : []),
    ...(projectPlatforms.includes('android')
      ? ['arm64-v8a', 'armeabi-v7a', 'x86_64'].map((abi) => androidLib(abi))
      : []),
  ]
  return rels.filter((rel) => existsSync(path.join(root, rel)))
}

/**
 * Apps this gen refreshes. An empty request binds every app the project includes.
 * A named platform binds only that app.
 * @param {readonly string[]} projectPlatforms
 * @param {readonly string[]} requested
 */
export function boundPlatforms(projectPlatforms, requested) {
  const named = requested.length > 0
  return {
    ios: projectPlatforms.includes('ios') && (!named || requested.includes('ios')),
    android: projectPlatforms.includes('android') && (!named || requested.includes('android')),
    web: projectPlatforms.includes('web') && (!named || requested.includes('web')),
  }
}

/**
 * Project-root files stay. Files under apps/ stay only for a platform this gen binds.
 * @param {string} file
 * @param {{ ios: boolean, android: boolean, web: boolean }} bound
 */
function forBoundPlatform(file, bound) {
  const platform = file.match(/^apps\/(ios|android|web)\//)?.[1]
  if (!platform) return true
  return bound[/** @type {'ios' | 'android' | 'web'} */ (platform)]
}

/**
 * Older `make gen` wrote the API module from `contracts/api` and inserted `pub mod api`.
 * Unhook that module so the crate compiles after those files are removed.
 * A hand-written `pub mod api` whose `mod.rs` lacks the generated banner stays.
 * @param {string} root
 */
function retireGeneratedApi(root) {
  for (const mod of [
    path.join(root, LOGIC_SERVICES, 'src', 'api', 'mod.rs'),
    path.join(root, LOGIC_CRATE, 'src', 'api', 'mod.rs'),
  ]) {
    if (!existsSync(mod)) continue
    if (!readFileSync(mod, 'utf8').includes('GENERATED by geeknative from contracts/api')) continue
    const lib = path.join(root, LOGIC_LIB)
    if (!existsSync(lib)) continue
    const source = readFileSync(lib, 'utf8')
    const next = source
      .replace(/^[ \t]*pub mod api;\r?\n/m, '')
      .replace(/^[ \t]*pub use services::api;\r?\n/m, '')
    if (next !== source) writeFileSync(lib, next)
  }
}

function emptyLogic() {
  return { sources: [], binaries: [], kept: [], timings: [], inputs: null, skipped: false, merge: false, tested: false, scope: null }
}

/**
 * `native` skips the crate even if it is still on disk. A missing app.json is reported
 * by contract generation, so Rust is left alone. A missing `logic` field means shared.
 * @param {string} root
 * @returns {'native' | 'shared' | 'unknown'}
 */
function logicMode(root) {
  if (!existsSync(path.join(root, 'contracts', 'app.json'))) return 'unknown'
  return readApp(root).logic
}

/**
 * Files this gen did not rewrite. A later check must not report them stale, and a later gen must not delete them.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} projectPlatforms
 * @param {{ ios: boolean, android: boolean, web: boolean }} bound
 * @param {string[]} already relative paths already kept, such as fingerprint binaries
 */
function preservedBindings(root, projectPlatforms, bound, already) {
  return [
    ...already,
    ...(bound.web || !projectPlatforms.includes('web') ? [] : existingWebGlue(root)),
    ...existingNativeLibs(root, projectPlatforms),
    ...existingSkippedBindings(root, projectPlatforms, bound),
  ]
}

/** Glue files UniFFI writes. Matched case-insensitively because the emitted Swift name is Logic.swift. */
const GLUE_NAMES = {
  ios: ['logic.swift', 'logicffi.h', 'logicffi.modulemap'],
  android: ['logic.kt'],
}

const GLUE_DIRS = {
  ios: 'apps/ios/App/Generated',
  android: 'apps/android/app/src/main/kotlin/app/generated',
}

/** Generated view models that sit beside a screen. Only files that still carry the generated banner. */
const FEATURE_VIEWMODELS = [
  ['ios', 'apps/ios/App/Features', '.swift'],
  ['android', 'apps/android/app/src/main/kotlin/app/features', '.kt'],
  ['web', 'apps/web/src/features', '.ts'],
]

/**
 * Bindings and view models for apps this gen left alone.
 * @param {string} root
 * @param {import('../codegen/app.js').PlatformId[]} projectPlatforms
 * @param {{ ios: boolean, android: boolean, web: boolean }} bound
 */
function existingSkippedBindings(root, projectPlatforms, bound) {
  /** @type {string[]} */
  const rels = []
  for (const platform of /** @type {const} */ (['ios', 'android'])) {
    if (!projectPlatforms.includes(platform) || bound[platform]) continue
    const dir = GLUE_DIRS[platform]
    const absDir = path.join(root, dir)
    if (!existsSync(absDir)) continue
    for (const name of readdirSync(absDir)) {
      if (GLUE_NAMES[platform].includes(name.toLowerCase())) rels.push(`${dir}/${name}`)
    }
  }
  if (projectPlatforms.includes('web') && !bound.web) {
    const hydrated = path.join(root, 'apps/web/src/generated/hydrated.ts')
    if (existsSync(hydrated) && readFileSync(hydrated, 'utf8').startsWith('// GENERATED by geeknative')) {
      rels.push('apps/web/src/generated/hydrated.ts')
    }
  }
  for (const [platform, dir, ext] of FEATURE_VIEWMODELS) {
    if (!projectPlatforms.includes(/** @type {'ios' | 'android' | 'web'} */ (platform)) || bound[platform]) continue
    for (const file of walk(path.join(root, dir))) {
      if (!file.endsWith(`ViewModel${ext}`)) continue
      if (!readFileSync(file, 'utf8').startsWith('// GENERATED by geeknative')) continue
      rels.push(rel(root, file))
    }
  }
  return rels
}

function existingWebGlue(root) {
  const dir = path.join(root, WEB_GLUE_DIR)
  if (!existsSync(dir)) return []
  /** @type {string[]} */
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile()) files.push(`${WEB_GLUE_DIR}/${entry.name}`)
  }
  return files
}
