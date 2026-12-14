<!-- geeknative:begin (managed by geeknative: replaced on upgrade. Add your own rules under "Project rules" at the end.) -->
# How to work in this repo

This repo is **one product, built natively** for the apps in `contracts/app.json` `platforms`: iOS (SwiftUI), Android (Kotlin + Jetpack Compose) and web (React + TanStack Start). A project keeps one, two, or all three. Screens, navigation chrome, and storage stay in each app. Read `logic` in `contracts/app.json` (missing means `shared`). When it is `shared`, product state lives in `logic/src/<name>_logic.rs`, re-exported from `logic/src/lib.rs`: a pure `load` and `reduce` the view models render and apply, without deciding transitions themselves. When it is `native`, each app implements that view model itself. Do not add `logic/`. Do not call `geeknative import-api` or a capability SDK. Do not edit `logic` by hand. Run `geeknative logic native` or `geeknative logic shared`, then follow `.geeknative/playbooks/logic.md`. The apps stay in step because every change goes through shared docs and contracts first, and you keep every platform in that list in step.

## 1. Every request is for every platform in this project

Read `platforms` from contracts/app.json (`ios`, `android`, `web`; missing means all three). Unless the user names a platform ("on Android, ...") or the spec marks something as platform-only, a request is done only when every platform in that list does it. Do not add an app the list leaves out. Whether `n/a` is allowed, whether a feature may ship on one platform first, and how far layouts may diverge are the project's `consistency` in contracts/app.json. See Consistency below.

## Consistency

Read `consistency` from contracts/app.json (`strict` or `adapted`; missing means `adapted`). Both tiers keep native controls and navigation chrome (DESIGN.md). The setting changes what you do:

| | `strict` | `adapted` |
|---|---|---|
| `n/a` | Never. `make lint` fails if a spec marks a platform `n/a`. | Allowed when the feature is not on that platform; write why in Platform notes. |
| Shipping one platform first | No. Finish the feature on every platform before starting the next. | Only when the user asks, or the other platforms are `n/a`. |
| Layouts | Same screens and behavior everywhere. SwiftUI, Compose and web controls stay native; do not copy one platform's chrome onto the others. | Screen structure and content order follow DESIGN.md. Further layout differences go in Platform notes. |

## 2. Triage first, and say it in one line

Before changing anything, decide what kind of request it is. State it as the first line of your reply, so the user can correct you early:

> **Feature:** notes list → spec/features/notes.md, strings · iOS, Android, Web

| The request...                                      | Type              | Update first                                             | Playbook                                    |
|-----------------------------------------------------|-------------------|----------------------------------------------------------|---------------------------------------------|
| describes an app, or changes what it is or who it's for | Product       | PRODUCT.md, DESIGN.md, spec/navigation.md, feature specs | .geeknative/playbooks/product.md            |
| adds a screen, flow or capability                   | Feature           | a new `spec/features/<id>.md`                            | .geeknative/playbooks/feature.md            |
| changes how something existing behaves              | Behavior change   | that feature's spec                                      | .geeknative/playbooks/feature.md            |
| changes the look and feel                           | Design            | DESIGN.md and/or contracts/tokens.json                   | .geeknative/playbooks/design.md             |
| changes wording only                                | Copy              | contracts/strings/*.json, then `make gen`                | none                                        |
| reports something broken                            | Bug               | the spec, only if it was silent or wrong                 | .geeknative/playbooks/bug.md                |
| names one platform                                  | Platform-specific | the feature's "Platform notes", if users can see it      | .geeknative/playbooks/platform-specific.md  |
| is about tooling, dependencies, builds, environments or refactoring | Engineering     | nothing                                                  | .geeknative/playbooks/engineering.md        |
| asks a question                                     | Question          | nothing: answer it, don't edit files                     | none                                        |

- A request can be several types at once (a feature usually adds copy too).
- Keep it proportional: small tweaks don't need new spec files. Update a doc only when what it says changes.
- If the user says "plan", "spec only" or "don't build yet", stop after updating the docs.

## 3. Where things live

| What | Source of truth |
|---|---|
| What the product is, who it's for, glossary | PRODUCT.md |
| Visual language, components, what adapts per platform | DESIGN.md |
| How each feature behaves, with acceptance criteria | `spec/features/<id>.md` (start from .geeknative/templates/feature.md) |
| Screens and routes | spec/navigation.md |
| Decisions and assumptions, dated | spec/decisions.md |
| App name, ID, version, locale, consistency, icons, platform settings, which apps this project maintains, whether product state is shared Rust or per app, and installed capability packages | contracts/app.json |
| Installed capability package coordinates | contracts/packages.json |
| Backend URLs, feature flags and other per-environment settings | contracts/config.json |
| Secret keys (names only; values live in .env and are never committed) | contracts/config.json `secrets` |
| Notifications (inbox, device preference, Firebase push installs) | `NotificationsRepository` and `InstallRegistry` / `installs.ts` in each app, plus `admin/` and `scripts/notify.mjs`. See .geeknative/playbooks/notifications.md |
| Colors, spacing, radii, icon sizes and type | contracts/tokens.json |
| The typeface, one for every app in this project | contracts/tokens.json `font`, with the files in contracts/fonts (`make font FAMILY=...`) |
| All user-facing text | `contracts/strings/<locale>.json` |
| Shared business rules, models, and HTTP calls, only when `logic` is `shared` | A feature's rules live in `logic/src/<name>_logic.rs`, re-exported from `logic/src/lib.rs` (`mod <name>_logic; pub use <name>_logic::*`). A dropped OpenAPI document is imported with `geeknative import-api <file>`, which writes `logic/src/api/<segment>.rs` (`sdk::http`) and `pub mod api;` in `logic/src/lib.rs`. The server address is `apiBaseUrl` in `contracts/config.json`. The geeknative-logic SDK owns the bridge. `make gen` writes the bridges, the bindings, and each store's view model and repository interface beside that feature's screen. Do not add `ffi.rs`, `wasm.rs`, or edit `glue.rs` or a generated view model. When `logic` is `native`, the same rules live in each app's `<Name>ViewModel`. |
| Icons (Lucide names, or your own SVGs in contracts/icons) | contracts/icons.json |
| Photos, video, documents and the app icon | `assets/` (`images/`, `videos/`, `documents/`, `icon.png`, optional `android/`). Names are lowercase words with hyphens, such as `logo.png` or `empty-state.png`. No splash file. Fonts stay in `contracts/fonts` (`make font`) |
| Which platform has what | feature front matter → `make parity` → spec/parity.md |

`make gen` compiles contracts/ and assets/ into each app (`Generated/` with `Icons.xcassets`, `Fonts/`, `AppAssets` and `AppIcon.xcassets`; `generated/` including `AppConfig`, `assets.ts`, optional `generated/api/<Task>` files, one per `contracts/api/<task>.json`, `generated_*.xml`, `res/drawable/generated_*`, `res/font/generated_*`, the Android launcher mipmaps, `Identity.xcconfig`, `identity.properties`, `.env.example`, and `apps/web/public/favicon.ico`). When `logic` is `shared`, it also reads `logic/src/lib.rs` and the feature modules it re-exports and, through the geeknative-logic SDK, writes `logic/src/glue.rs` and stamps that SDK version, then `Logic.kt`, `Logic.swift`, and the web glue under `apps/web/src/generated/logic/`. One crate still builds one library. For each `<Name>Store` it writes `<Name>ViewModel` and the `<Name>Repository` interface (`use<Name>ViewModel` on web) beside that feature's screen. When `logic` is `native`, `make gen` does not read a crate, and each app keeps the view model it wrote. Screens call that view model. Repository implementations stay in the same feature folder. `AppSecrets.swift` and `AppSecrets.kt` are built from `.env` and git-ignored. Never edit generated files: change the contract, `assets/`, or, when `logic` is `shared`, the Rust, then regenerate.
## 4. The loop

1. **Update the source of truth** (section 3).
2. **Regenerate** with `make gen` if contracts changed.
3. **Implement on each platform.** Before editing under `apps/<platform>/`, read `apps/<platform>/AGENTS.md`.
   - If you can run sub-agents in parallel, give each platform its own, with the spec path, the acceptance criteria IDs and what changed in contracts/. Only you, the lead, edit `spec/`, `contracts/`, PRODUCT.md and DESIGN.md; platform agents report gaps back to you.
   - Otherwise, do the platforms one after another.
4. **Verify** with `make check-<platform>` for each platform in contracts/app.json (or `make check` for all of them). Fix until they pass. Each one also lints that app's code: user-facing text written in code, test IDs no spec lists, and centered screen titles.
5. **Record** each platform's status in the feature's front matter, then run `make parity`.
6. **Report** one line per platform (done, partial or skipped, and why), the checks you ran, and any assumptions you made.

## 5. Keeping the apps aligned

- **Build from the spec, not by porting.** Don't translate another app's code. If you had to read another app's code to know how something should behave, the spec has a gap: fix the spec first.
- **Same names everywhere.** A feature `notes` is `NotesScreen`, `NotesViewModel` and `NotesRepository` in every app, in each app's notes feature folder. When `logic` is `shared`, `make gen` writes the view model and the repository interface from `NotesStore`. When `logic` is `native`, you write that view model in each app. The screen and the repository implementation live in that folder. One search finds each app.
- **Same IDs everywhere.** Test IDs (`notes.addButton`), storage keys and stored values match across apps.
- **Tests name acceptance criteria.** Put the ID (for example `AC-notes-2`) in each test's name, so `make parity` can show coverage.
- **Native, not identical.** Features, flows, data, copy and brand match. Navigation chrome, controls, gestures and system conventions follow each platform. DESIGN.md says which is which. How far layouts may diverge is Consistency above.
- **One feature at a time.** Finish a feature on every platform before starting the next, unless Consistency allows shipping one platform first.
- **Spec changes ripple.** If building one platform changes the spec, recheck the platforms you already did.
- **Notifications.** The starter ships `NotificationsRepository` with a local implementation and a remote one. Features call that repository. They do not talk to the notification center or a push provider themselves. See .geeknative/playbooks/notifications.md.
- **Capability packages are installed, not copied into the app.** When `logic` is `shared` and a feature needs a device API, run `geeknative add-package <crate>` (location: `geeknative add-package geeknative-location`, blob: `geeknative add-package geeknative-blob`, camera: `geeknative add-package geeknative-camera`, haptic: `geeknative add-package geeknative-haptic`, file system: `geeknative add-package geeknative-file-system`, secure store: `geeknative add-package geeknative-secure-store`, screen capture: `geeknative add-package geeknative-screen-capture`, screen orientation: `geeknative add-package geeknative-screen-orientation`, keep awake: `geeknative add-package geeknative-keep-awake`, hinge: `geeknative add-package geeknative-hinge`, image picker: `geeknative add-package geeknative-image-picker`, image manipulator: `geeknative add-package geeknative-image-manipulator`, maps: `geeknative add-package geeknative-maps`, speech: `geeknative add-package geeknative-speech`, sms: `geeknative add-package geeknative-sms`, video: `geeknative add-package geeknative-video`, widgets: `geeknative add-package geeknative-widgets`, calendar: `geeknative add-package geeknative-calendar`, clipboard: `geeknative add-package geeknative-clipboard`, sharing: `geeknative add-package geeknative-sharing`, crypto: `geeknative add-package geeknative-crypto`). That writes `contracts/packages.json`, adds the id to `contracts/app.json` `sdks`, and links crates.io, npm, Swift Package Manager, and Maven. Then `make gen` stamps `geeknative-sdk-core` plus the crate onto `logic/Cargo.toml` and registers the host in `AppSdks`. Call the crate from `logic/src/` (`geeknative_location::get_current_location`, `geeknative_blob::create`). Do not call `CLLocationManager`, `LocationManager`, or `navigator.geolocation` in app code. Do not edit `project.pbxproj`, `app/build.gradle.kts`, or `apps/web/package.json` for a package: `add-package` rewrites `apps/ios/GeeknativePackages/Package.swift` and `apps/android/geeknative.packages.gradle.kts`. A `native` project does not install packages. Mock with `sdk::plugin::install_mock_plugin("location", ...)` in Rust and `LogicSdk.registerPlugin` / `registerLogicPlugin` in the apps.
- **Product state follows `logic` in `contracts/app.json`.** When it is `native`, each app implements `<Name>ViewModel` (`use<Name>ViewModel` on web) beside `<Name>Screen`. It loads stored ids, applies the user's choice, and persists through `<Name>Repository`. Do not add `logic/`. Do not call `geeknative import-api`. Do not reimplement the same rule a second way in another file. When it is `shared`, product state goes in `logic/src/<name>_logic.rs`. For a feature `<name>`, export `<Name>State`, `<Name>Action`, `<Name>Effect`, `<Name>Step`, `<Name>Store`, `<name>_load`, and `<name>_reduce` as `pub` items in that file, and re-export the module from `logic/src/lib.rs` (`mod <name>_logic; pub use <name>_logic::*`), then run `make gen`. `load` interprets stored input. `reduce` is the only place a user event changes state. Both are pure and synchronous. `<Name>Store` keeps the current snapshot: private fields, `new` calls `load`, `state` returns the snapshot, and `dispatch` calls `reduce` and returns the effects. Effects are the only outputs that cause I/O or navigation: the view model copies `state()` into its observable after `dispatch`, matches on the effects, and calls the repository or the router. It does not compute the next state. Shared HTTP and realtime calls can also be `pub async fn` in a `pub mod`, including modules written by `geeknative import-api`. A live socket is `sdk::ws` plus the app pipe (`LogicRealtime` on iOS and Android, `core/LogicSdk.ts` on web). Set `wsUrl` and `realtimeEnabled` in `contracts/config.json`. The repository sets the auth token, drains events, and calls stop. Screens do not open the socket. Do not add `contracts/realtime.json`. Screens render `State` and send `Action`. Repositories stay the storage boundary and store raw values. Rust never touches UserDefaults, DataStore, or localStorage. Strings, tokens, and icons stay in `contracts/`; Rust returns ids. Enum variants are unit or named fields. Types that can cross are `bool`, `i32`, `i64`, `f64`, `String`, `Option`, `Vec`, and structs or enums defined in the feature file or a `pub mod`. `&str` is only a direct function argument. A `pub use` in `lib.rs` of a module declared there is exported at the crate root. A `pub mod` is exported under its module path. Helpers stay private or `pub(crate)` in the feature file. Do not add a second reducer in Swift, Kotlin, or TypeScript. The store is the one object the SDK exports (`new`, `state`, `dispatch`). Do not add callbacks, async methods, or a process-global store. One screen owns the store. A second screen that needs the same snapshot receives that object. It does not call `new` again. If a rule cannot be expressed as `load`, `reduce`, and that store, change the spec. Platform tests name every `AC-*` and assert against the generated functions. The transition table is tested in the Rust crate. Native chrome stays native. The geeknative-logic SDK owns the bridge and the UniFFI and wasm-bindgen versions. `make gen` writes it, and the same function is available from Kotlin, Swift, and JavaScript, with a camelCase name (`settings_load` becomes `settingsLoad`). On web, build a data-carrying action with its generated factory (for example `selectAppearance`), because that bridge cannot construct one. After a GeekNative upgrade, run `make gen` again. Do not edit `glue.rs`, `Logic.swift`, `Logic.kt`, or `apps/web/src/generated/logic/`.- **No backend yet.** Features read and write through a repository interface with local implementations (UserDefaults, DataStore, localStorage, in-memory, on-disk JSON). When a backend arrives, only the repositories change. Put the server address in `contracts/config.json` as `apiBaseUrl`, one absolute URL per environment. When `logic` is `shared` and the user drops an OpenAPI 3.1 document, run `geeknative import-api <file>` (or `make import-api SPEC=<file>`). A `native` project does not call `import-api`. That writes `logic/src/api/<segment>.rs`, one module per first path segment, with a `pub async fn` per operation calling `sdk::http`, and adds `pub mod api;` to `logic/src/lib.rs`. Do not write those HTTP functions by hand. Then run `make gen`. Call the generated function from a repository only after `apiBaseUrl` is set. Do not add `contracts/api/`.
## 6. Ask or assume

Ask only when a wrong guess is expensive to undo: the data model, the navigation structure, deleting features or data, or anything irreversible. Otherwise pick the conventional option, note it under "Assumptions" in the spec (and in spec/decisions.md if it affects more than one feature), and mention it in your report.

## 7. Done means

- The docs and contracts describe the new behavior.
- `make gen` leaves no changes.
- Checks pass for every platform you touched, and the full `make check` passes: it also lints the specs (stale statuses, an out-of-date spec/parity.md).
- Each platform's status is recorded and spec/parity.md is current.
- Anything left undone is in your report, with the reason.

## Commands

| Command | What it does |
|---|---|
| `make doctor` | Checks the toolchains for the apps in contracts/app.json `platforms` (`make doctor FIX=1` installs what it can) |
| `make gen` | Regenerates app code from contracts/. When `logic` is `shared`, also compiles `logic/src/lib.rs` |
| `make font FAMILY="Open Sans"` | Switches the typeface of every app in this project to a Google Fonts family (`FAMILY=system` for each platform's own) |
| `make add-package CRATE=geeknative-location` | Install a capability package (crates.io, npm, Swift Package Manager, Maven) and run gen. Blob: `CRATE=geeknative-blob`. Camera: `CRATE=geeknative-camera`. Haptic: `CRATE=geeknative-haptic`. File system: `CRATE=geeknative-file-system`. Secure store: `CRATE=geeknative-secure-store`. Screen capture: `CRATE=geeknative-screen-capture`. Screen orientation: `CRATE=geeknative-screen-orientation`. Keep awake: `CRATE=geeknative-keep-awake`. Hinge: `CRATE=geeknative-hinge`. Image picker: `CRATE=geeknative-image-picker`. Image manipulator: `CRATE=geeknative-image-manipulator`. Maps: `CRATE=geeknative-maps`. Speech: `CRATE=geeknative-speech`. SMS: `CRATE=geeknative-sms`. Video: `CRATE=geeknative-video`. Widgets: `CRATE=geeknative-widgets`. Calendar: `CRATE=geeknative-calendar`. Clipboard: `CRATE=geeknative-clipboard`. Sharing: `CRATE=geeknative-sharing`. Crypto: `CRATE=geeknative-crypto` |
| `make check` | Validates contracts, then builds and tests every app in contracts/app.json |
| `make check-ios`, `make check-android`, `make check-web` | One app; full logs go to .geeknative/logs/ |
| `make run-ios`, `make run-android`, `make run-web` | Builds and launches one app (`HOT=1` or the `hot` goal on `run-ios` or `run-android` enables live UI hot reload; Make rejects `--hot`) |
| `make run-all` | Starts the web dev server and launches iOS or Android from the same terminal (`HOT=1` or the `hot` goal hot-reloads native apps; otherwise `r` rebuilds them. Make rejects `--hot`) |
| `make parity` | Updates spec/parity.md |
| `make pin` | For a project created from a geeknative checkout: moves it to a fresh snapshot of that checkout (`make doctor` says when there's a newer one) |
| `make upgrade` | Replaces framework files from the installed geeknative, merging ones you edited (`npx geeknative@latest upgrade` the first time) |
| `make migrate` | Applies/prepares pending project-owned migrations (`DRY_RUN=1` to preview). Agent-assisted work lands in `.geeknative/migrations/pending/MIGRATION.md`; mark done with `geeknative migrate --complete <id>`. Opt-in; restore the previous commit if you prefer the old project |
| `make lint` | Finds hardcoded text, test IDs no spec lists, centered titles, stale statuses and a stale parity.md (`make check` runs it too) |
| `npm run admin` | Starts the local notifications admin console (`http://localhost:4010`) to connect Firebase, view devices and send pushes |
| `npm run notify -- "Title" "Body"` | Sends a push notification to registered devices (`--platform`, `--token`, `--user`, or `--prune`) |

**Working from outside this folder.** Claude Code loads this project's hooks and platform agents (.claude/) only when the session starts in this folder. If yours started elsewhere (a parent folder, another repo), they aren't active: run `make gen` yourself after every contract edit, brief general-purpose agents with the platform's AGENTS.md, and rely on `make check`, which enforces the same rules as the hooks. Better: start the session in this folder.

Add `ENV=staging` (or another environment from contracts/config.json) to `make check*` and `make run-*` to build that environment instead of the default.
<!-- geeknative:end -->

## Project rules

<!-- Your own rules go here. They override the defaults above, and geeknative upgrades never touch them. -->
