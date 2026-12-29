// @ts-check
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { templateDir } from '../lib/project.js'

/**
 * Project-owned migrations. `geeknative upgrade` never runs these; `geeknative migrate` does.
 *
 * @typedef {'pending' | 'prepared' | 'completed'} MigrationStatus
 * @typedef {{
 *   id: string,
 *   since: string,
 *   kind: 'scripted' | 'agent-assisted',
 *   title: string,
 *   run?: (root: string, options: { dryRun: boolean }) => { changed: string[], regen?: boolean },
 *   objective?: string,
 *   platforms?: string[],
 *   changes?: string[],
 *   validation?: string[],
 *   guide?: string,
 * }} Migration
 */

/** @type {Migration[]} */
export const MIGRATIONS = [
  {
    id: 'favicon-ico',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Point the web shell at the generated favicon.ico',
    run: pointWebShellAtFavicon,
  },
  {
    id: 'logic-log-plugin',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Print shared-logic errors in the web dev server',
    run: addLogicLogPlugin,
  },
  {
    id: 'dev-error-overlay',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Show shared-logic and rebuild errors on the debug screen',
    run: addDevErrorOverlay,
  },
  {
    id: 'firebase-project-platforms',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Connect Firebase only for the platforms in this project',
    run: updateFirebasePlatforms,
  },
  {
    id: 'admin-responsive',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Make the notifications admin dashboard fit a narrow window',
    run: updateAdminResponsive,
  },
  {
    id: 'firestore-install-rules',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Let a permitted install write its Firestore device row',
    run: updateFirestoreInstallRules,
  },
  {
    id: 'selective-view-models',
    since: '0.1.1',
    kind: 'agent-assisted',
    title: 'Read generated view models by field instead of the all-fields web hook',
    platforms: ['web', 'android'],
    objective:
      'After make gen, web screens call the generated provider, selector, and actions. Hot Android screens collect per-field StateFlows. iOS screens keep reading view model properties.',
    changes: [
      'On web, replace every `use<Name>ViewModel()` call. Wrap the screen in `<Name>ViewModelProvider`. Read fields with `use<Name>State((state) => state.field)`. Call actions from `use<Name>Actions()`.',
      'Keep `perform<Name>Action`, the repository interface, and stored-input queries. Those exports stay.',
      'A selector returns a field or a primitive. Do not return a new object from the selector.',
      'Keep high-frequency data such as animation frames out of React state. Draw that data from a loop, and subscribe only to the fields the tree displays.',
      'On Android, a hot screen collects the generated field `StateFlow`s. Collecting `uiState` still recomposes when any field changes. Simple screens may keep collecting `uiState`.',
      'iOS screens keep reading `viewModel.field`. The generated view model now stores each field, so a view updates only for the fields it reads.',
    ],
    validation: [
      '`make gen` leaves no unexpected generated diffs after the screen edits.',
      '`make check` passes on every platform in `contracts/app.json`.',
    ],
    guide:
      'Generated view models are replaced by `make gen`. Screens, tests, and hand-written bridges are project-owned. Delete a local selector bridge once the screen uses the generated hooks.',
  },
  {
    id: 'logic-release-profile',
    since: '0.1.1',
    kind: 'scripted',
    title: 'Build shared Rust app libraries with the release profile',
    run: addLogicReleaseProfile,
  },
  {
    id: 'dispatch-returns-step',
    since: '0.1.1',
    kind: 'agent-assisted',
    title: 'Return the step from each store dispatch',
    platforms: ['ios', 'android', 'web'],
    objective:
      'Each `<Name>Store.dispatch` returns `<Name>Step`. `make gen` then writes view models that apply `step.state` and perform `step.effects`.',
    changes: [
      'In every feature store, change `dispatch` to return `<Name>Step` instead of `Vec<<Name>Effect>`. Keep the snapshot update: `self.state = step.state`, then return `step`.',
      'Update store tests that compared `dispatch` to `step.effects`. Compare the returned step, and assert `store.state()` equals `step.state`.',
      'Run `make gen`. Generated view models, UniFFI bindings, and wasm glue are replaced. Do not edit those files.',
      'Screens keep calling the generated view model. They do not call `store.dispatch`.',
    ],
    validation: [
      '`make gen` leaves no unexpected generated diffs after the store edits.',
      '`make check` passes on every platform in `contracts/app.json`.',
    ],
    guide:
      'Store source is project-owned. Generated view models and bindings are replaced by `make gen`. A store that still returns only effects fails gen.',
  },
]

const LOGIC_RELEASE_PROFILE = `
# App libraries are built with --release. Line tables keep panic file and line.
[profile.release]
opt-level = 3
lto = "thin"
codegen-units = 1
debug = "line-tables-only"
strip = "debuginfo"
`

/**
 * Adds the release profile used for app libraries. A workspace that already has
 * `[profile.release]` is left alone. Native projects have no `core/Cargo.toml`.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function addLogicReleaseProfile(root, { dryRun }) {
  const relative = 'core/Cargo.toml'
  const file = path.join(root, relative)
  if (!existsSync(file)) return { changed: [] }
  const text = readFileSync(file, 'utf8')
  if (/^\[profile\.release\]/m.test(text)) return { changed: [] }
  if (!dryRun) {
    const prefix = text.endsWith('\n') ? text : `${text}\n`
    writeFileSync(file, `${prefix}${LOGIC_RELEASE_PROFILE}`)
  }
  return { changed: [relative] }
}

const LOGIC_LOG_IMPORT = "import { geeknativeLogicLog } from './logic-log-plugin.ts'\n"
const WASM_IMPORT = "import { geeknativeWasm } from './wasm-plugin.ts'\n"

/**
 * Inserts the dev-server logic log plugin into an untouched Vite config.
 * A config that already has it, or that no longer calls `geeknativeWasm()`, is left alone.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function addLogicLogPlugin(root, { dryRun }) {
  const configRel = 'apps/web/vite.config.ts'
  const pluginRel = 'apps/web/logic-log-plugin.ts'
  const configPath = path.join(root, configRel)
  const pluginPath = path.join(root, pluginRel)
  if (!existsSync(configPath)) return { changed: [] }
  const text = readFileSync(configPath, 'utf8')
  if (text.includes('geeknativeLogicLog')) return { changed: [] }
  if (!text.includes(WASM_IMPORT.trim()) || !text.includes('geeknativeWasm()')) {
    console.error(
      'logic-log-plugin: apps/web/vite.config.ts does not match the template, so browser logic errors stay in the browser console until geeknativeLogicLog() is added.',
    )
    return { changed: [] }
  }
  const plugin = `import type { Plugin } from 'vite'

/** Prints shared-logic errors forwarded from the browser during \`make run-web\`. */
export function geeknativeLogicLog(): Plugin {
  return {
    name: 'geeknative-logic-log',
    apply: 'serve',
    configureServer(server) {
      server.ws.on('geeknative:logic-error', (line: unknown) => {
        if (typeof line !== 'string' || line.length === 0) return
        server.config.logger.error(line)
      })
    },
  }
}
`
  if (!dryRun) {
    writeFileSync(pluginPath, plugin)
    const next = text
      .replace(WASM_IMPORT, `${LOGIC_LOG_IMPORT}${WASM_IMPORT}`)
      .replace('geeknativeWasm(),', 'geeknativeWasm(), geeknativeLogicLog(),')
    writeFileSync(configPath, next)
  }
  return { changed: [configRel, pluginRel] }
}

const DEV_ERROR_FILES = [
  'apps/ios/App/Core/DevErrorOverlay.swift',
  'apps/android/app/src/debug/kotlin/app/core/DevErrorOverlay.kt',
  'apps/android/app/src/release/kotlin/app/core/DevErrorOverlay.kt',
  'apps/web/src/core/DevErrorOverlay.tsx',
]

const DEV_ERROR_BUNDLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'dev-error')

/**
 * Copies the debug overlay into a project that does not have it, and mounts it when the
 * app roots still match the template. A root that has drifted is left alone.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function addDevErrorOverlay(root, { dryRun }) {
  /** @type {string[]} */
  const changed = []
  let copiedOverlay = false
  for (const relative of DEV_ERROR_FILES) {
    const dest = path.join(root, relative)
    if (existsSync(dest)) continue
    copiedOverlay = true
    changed.push(relative)
    if (!dryRun) {
      mkdirSync(path.dirname(dest), { recursive: true })
      writeFileSync(dest, readFileSync(path.join(DEV_ERROR_BUNDLE, relative)))
    }
  }
  changed.push(
    ...patchDevError(root, 'apps/web/src/routes/__root.tsx', dryRun, (text) => {
      if (text.includes('DevErrorOverlay')) return text
      if (!text.includes("from '#/core/AppearanceEffect'") || !text.includes('<AppearanceEffect />')) {
        console.error(
          'dev-error-overlay: apps/web/src/routes/__root.tsx does not match the template. Mount <DevErrorOverlay /> once in the shell.',
        )
        return text
      }
      return text
        .replace("from '#/core/AppearanceEffect'\n", "from '#/core/AppearanceEffect'\nimport { DevErrorOverlay } from '#/core/DevErrorOverlay'\n")
        .replace('<AppearanceEffect />', '<DevErrorOverlay />\n      <AppearanceEffect />')
    }),
  )
  changed.push(
    ...patchDevError(root, 'apps/ios/App/Core/RootView.swift', dryRun, (text) => {
      if (text.includes('DevErrorOverlay')) return text
      const anchor = 'path = (note.object as? String) == "settings" ? [.settings] : []\n        }\n    }'
      if (!text.includes(anchor)) {
        console.error(
          'dev-error-overlay: apps/ios/App/Core/RootView.swift does not match the template. Add .overlay { DevErrorOverlay() } on the root.',
        )
        return text
      }
      return text.replace(
        anchor,
        'path = (note.object as? String) == "settings" ? [.settings] : []\n        }\n        .overlay(alignment: .bottom) { DevErrorOverlay() }\n    }',
      )
    }),
  )
  changed.push(
    ...patchDevError(root, 'apps/ios/App/Core/LogicSdk.swift', dryRun, (text) => {
      if (text.includes('DevErrorSupport.start()')) return text
      const anchor = 'storage: UserDefaultsPlatformStorage(defaults: defaults)\n        )\n    }'
      if (!text.includes(anchor)) {
        console.error(
          'dev-error-overlay: apps/ios/App/Core/LogicSdk.swift does not match the template. Call DevErrorSupport.start() after configureLogicSdk in configureLive.',
        )
        return text
      }
      return text.replace(anchor, 'storage: UserDefaultsPlatformStorage(defaults: defaults)\n        )\n        DevErrorSupport.start()\n    }')
    }),
  )
  changed.push(
    ...patchDevError(root, 'apps/android/app/src/main/kotlin/app/MainActivity.kt', dryRun, (text) => {
      if (text.includes('DevErrorOverlay()')) return text
      if (!text.includes('AppNavigation()')) {
        console.error(
          'dev-error-overlay: MainActivity.kt does not match the template. Call DevErrorOverlay() beside AppNavigation().',
        )
        return text
      }
      let next = text.replace('AppNavigation()', 'AppNavigation()\n                        DevErrorOverlay()')
      if (!next.includes('import app.core.DevErrorOverlay')) {
        next = next.replace('import app.core.LocalAppContainer', 'import app.core.DevErrorOverlay\nimport app.core.LocalAppContainer')
      }
      return next
    }),
  )
  changed.push(
    ...patchDevError(root, 'apps/android/app/src/main/kotlin/app/core/LogicSdk.kt', dryRun, (text) => {
      if (text.includes('DevErrorSupport.start()')) return text
      const anchor = 'storage = DataStorePlatformStorage(context.applicationContext.logicDataStore),\n            )\n        } catch'
      if (!text.includes(anchor)) {
        console.error(
          'dev-error-overlay: LogicSdk.kt does not match the template. Call DevErrorSupport.start() after configureLogicSdk in configureLive.',
        )
        return text
      }
      return text.replace(
        anchor,
        'storage = DataStorePlatformStorage(context.applicationContext.logicDataStore),\n            )\n            DevErrorSupport.start()\n        } catch',
      )
    }),
  )
  if (copiedOverlay) changed.push(...ensureDevErrorStrings(root, dryRun))
  return { changed: changed.filter(Boolean) }
}

/**
 * The overlay reads these keys. Add them when the panel is copied into a project that
 * does not have them yet.
 * @param {string} root
 * @param {boolean} dryRun
 * @returns {string[]}
 */
function ensureDevErrorStrings(root, dryRun) {
  const relative = 'contracts/strings/en.json'
  const file = path.join(root, relative)
  if (!existsSync(file)) return []
  let text = readFileSync(file, 'utf8')
  const keys = [
    ['"devError.dismiss"', '  "devError.dismiss": "Dismiss"'],
    ['"devError.inLocation"', '  "devError.inLocation": "in {at}"'],
  ]
  let changed = false
  for (const [needle, line] of keys) {
    if (text.includes(needle)) continue
    text = text.replace(/\n}\s*$/, `,\n${line}\n}`)
    changed = true
  }
  if (!changed) return []
  if (!dryRun) writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`)
  return [relative]
}

/**
 * @param {string} root
 * @param {string} relative
 * @param {boolean} dryRun
 * @param {(text: string) => string} edit
 * @returns {string[]}
 */
function patchDevError(root, relative, dryRun, edit) {
  const file = path.join(root, relative)
  if (!existsSync(file)) return []
  const text = readFileSync(file, 'utf8')
  const next = edit(text)
  if (next === text) return []
  if (!dryRun) writeFileSync(file, next)
  return [relative]
}

const OLD_FAVICON_LINK = `{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }`
const NEW_FAVICON_LINK = `{ rel: 'icon', href: '/favicon.ico' }`

/**
 * Rewrites the template's old favicon link. Leaves a shell that already points at favicon.ico,
 * or any other icon link, alone.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function pointWebShellAtFavicon(root, { dryRun }) {
  const relative = 'apps/web/src/routes/__root.tsx'
  const file = path.join(root, relative)
  if (!existsSync(file)) return { changed: [] }
  const text = readFileSync(file, 'utf8')
  if (!text.includes(OLD_FAVICON_LINK)) return { changed: [] }
  if (!dryRun) writeFileSync(file, text.replace(OLD_FAVICON_LINK, NEW_FAVICON_LINK))
  return { changed: [relative] }
}

/**
 * @param {string} a
 * @param {string} b
 * @returns {number} negative when a < b, 0 when equal, positive when a > b
 */
export function compareSemver(a, b) {
  const parse = (/** @type {string} */ v) =>
    String(v)
      .replace(/^v/, '')
      .split(/[.+-]/)
      .map((part) => {
        const n = Number(part)
        return Number.isFinite(n) ? n : 0
      })
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff) return diff
  }
  return 0
}

/** Ids of every migration known to this CLI, in registry order. */
export function knownMigrationIds(list = MIGRATIONS) {
  return list.map((migration) => migration.id)
}

/** @param {Migration} migration */
export function isAgentAssisted(migration) {
  return migration.kind === 'agent-assisted'
}

/**
 * Migrations introduced at or before `cliVersion` that are not yet completed.
 * Prepared agent-assisted migrations stay here until `migrate --complete <id>`.
 * @param {{ migrations?: string[] } | null | undefined} lock
 * @param {string} cliVersion
 * @param {Migration[]} [list]
 */
export function pending(lock, cliVersion, list = MIGRATIONS) {
  const completed = new Set(lock?.migrations ?? [])
  return list.filter(
    (migration) => !completed.has(migration.id) && compareSemver(migration.since, cliVersion) <= 0,
  )
}

const FIREBASE_PLATFORM_FILES = [
  {
    relative: 'scripts/connect-firebase.mjs',
    stale: (/** @type {string} */ text) => text.includes("ensureApp(token, projectId, 'iosApps'") && !text.includes("platforms.includes('ios')"),
  },
  {
    relative: 'scripts/notify.mjs',
    stale: (/** @type {string} */ text) => text.includes('return { connected: false, projectId: null }') && !text.includes('export function projectPlatforms()'),
  },
  {
    relative: 'admin/index.html',
    stale: (/** @type {string} */ text) => text.includes('<option value="ios">iOS only</option>') && !text.includes('function applyPlatforms()'),
  },
]

/**
 * Replaces the Firebase connect script, notify status, and admin page when they still
 * register every platform. A file that no longer matches the old template is left alone.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function updateFirebasePlatforms(root, { dryRun }) {
  /** @type {string[]} */
  const changed = []
  const template = templateDir()
  for (const file of FIREBASE_PLATFORM_FILES) {
    const dest = path.join(root, file.relative)
    if (!existsSync(dest)) continue
    const current = readFileSync(dest, 'utf8')
    if (!file.stale(current)) continue
    const incoming = path.join(template, file.relative)
    if (!existsSync(incoming)) {
      console.error(`firebase-project-platforms: the template is missing ${file.relative}.`)
      continue
    }
    changed.push(file.relative)
    if (!dryRun) writeFileSync(dest, readFileSync(incoming))
  }
  return { changed }
}

/**
 * Replaces the admin page when it is still the stock dashboard and does not have the
 * responsive layout. A page that no longer looks like that dashboard is left alone.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function updateAdminResponsive(root, { dryRun }) {
  const relative = 'admin/index.html'
  const dest = path.join(root, relative)
  if (!existsSync(dest)) return { changed: [] }
  const current = readFileSync(dest, 'utf8')
  if (current.includes('layout:responsive')) return { changed: [] }
  if (!current.includes('geeknative · Notifications') || !current.includes('id="composer"')) {
    console.error('admin-responsive: admin/index.html does not match the template. Make the dashboard layout fit a narrow window.')
    return { changed: [] }
  }
  const incoming = path.join(templateDir(), relative)
  if (!existsSync(incoming)) {
    console.error('admin-responsive: the template is missing admin/index.html.')
    return { changed: [] }
  }
  if (!dryRun) writeFileSync(dest, readFileSync(incoming))
  return { changed: [relative] }
}

/**
 * Replaces firestore.rules when they still call the missing App Check helper.
 * Firestore rules cannot read an App Check token, so that check denied every install write.
 * @param {string} root
 * @param {{ dryRun: boolean }} options
 * @returns {{ changed: string[] }}
 */
function updateFirestoreInstallRules(root, { dryRun }) {
  const relative = 'firestore.rules'
  const dest = path.join(root, relative)
  if (!existsSync(dest)) return { changed: [] }
  const current = readFileSync(dest, 'utf8')
  if (!current.includes('request.appCheck') && !current.includes('appChecked()')) return { changed: [] }
  const incoming = path.join(templateDir(), relative)
  if (!existsSync(incoming)) {
    console.error('firestore-install-rules: the template is missing firestore.rules.')
    return { changed: [] }
  }
  if (!dryRun) writeFileSync(dest, readFileSync(incoming))
  return { changed: [relative] }
}

/**
 * @param {{ migrations?: string[], migrationsPrepared?: string[] } | null | undefined} lock
 * @param {Migration} migration
 * @returns {MigrationStatus}
 */
export function migrationStatus(lock, migration) {
  const completed = new Set(lock?.migrations ?? [])
  if (completed.has(migration.id)) return 'completed'
  const prepared = new Set(lock?.migrationsPrepared ?? [])
  if (prepared.has(migration.id)) return 'prepared'
  return 'pending'
}

/**
 * Migrations at or before `cliVersion`, with their lock status.
 * @param {{ migrations?: string[], migrationsPrepared?: string[] } | null | undefined} lock
 * @param {string} cliVersion
 * @param {Migration[]} [list]
 */
export function statuses(lock, cliVersion, list = MIGRATIONS) {
  return list
    .filter((migration) => compareSemver(migration.since, cliVersion) <= 0)
    .map((migration) => ({
      id: migration.id,
      title: migration.title,
      kind: migration.kind,
      status: migrationStatus(lock, migration),
    }))
}
