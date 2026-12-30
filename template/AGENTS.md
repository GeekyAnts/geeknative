<!-- geeknative:begin (managed by geeknative: replaced on upgrade. Add your own rules under "Project rules" at the end.) -->
# How to work in this repo

This repo is **one product, built natively** for the apps in `contracts/app.json` `platforms`: iOS (SwiftUI), Android (Kotlin + Jetpack Compose) and web (React + TanStack Start). A project keeps one, two, or all three. Screens, navigation chrome, and storage stay in each app. Read `logic` in `contracts/app.json` (missing means `shared`). When it is `shared`, product state lives in `core/crates/modules/<name>`, re-exported with `pub use <name>::*` from `core/crates/app/src/lib.rs`: a pure `load` and `reduce` the view models render and apply, without deciding transitions themselves. When it is `native`, each app implements that view model itself. Do not add `core/`. Do not call `geeknative import-api` or a capability SDK. Do not edit `logic` by hand. Run `geeknative logic native` or `geeknative logic shared`, then follow `.geeknative/playbooks/logic.md`. The apps stay in step because every change goes through shared docs and contracts first, and you keep every platform in that list in step.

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
| Public settings and secrets | `.env` at the project root. `GEEKNATIVE_PUBLIC_<NAME>__<environment>` is public. Every other key is a secret. |
| Notifications (inbox, presenter, banner, device preference, Firebase push installs) | `NotificationsRepository`, `NotificationPresentation`, and `InstallRegistry` / `installs.ts` in each app, plus `admin/` and `scripts/notify.mjs`. See .geeknative/playbooks/notifications.md |
| Colors, spacing, radii, icon sizes and type | contracts/tokens.json |
| The typeface, one for every app in this project | contracts/tokens.json `font`, with the files in contracts/fonts (`make font FAMILY=...`) |
| All user-facing text | `contracts/strings/<locale>.json` |
| Shared business rules, models, and HTTP calls, only when `logic` is `shared` | `core/crates/modules/<name>`, re-exported with `pub use <name>::*` from `core/crates/app/src/lib.rs`. Pure helpers used by two modules go in `core/crates/shared`. Backend calls go in `core/crates/services/src/api`. The file layout and dependency rules are in `.geeknative/playbooks/logic.md`. When `logic` is `native`, each app's `<Name>ViewModel`. |
| Icons (Lucide names, or your own SVGs in contracts/icons) | contracts/icons.json |
| Photos, video, documents and the app icon | `assets/` (`images/`, `videos/`, `documents/`, `icon.png`, optional `android/`). Names are lowercase words with hyphens, such as `logo.png` or `empty-state.png`. No splash file. Fonts stay in `contracts/fonts` (`make font`) |
| Which platform has what | feature front matter → `make parity` → spec/parity.md |

`make gen` compiles contracts/ and assets/ into each app (`Generated/` with `Icons.xcassets`, `Fonts/`, `AppAssets` and `AppIcon.xcassets`; `generated/` including `AppConfig`, `assets.ts`, `generated_*.xml`, `res/drawable/generated_*`, `res/font/generated_*`, the Android launcher mipmaps, `Identity.xcconfig`, `identity.properties`, `.env.example`, and `apps/web/public/favicon.ico`). When `logic` is `shared`, it also reads `core/crates/app/src/lib.rs` and the feature modules it re-exports and, through the geeknative-logic SDK, writes the bindings under `core/bindings` and stamps that SDK version, then `Logic.kt`, `Logic.swift`, and the web glue under `apps/web/src/generated/logic/`. One crate still builds one library. For each `<Name>Store` it writes `<Name>ViewModel` and the `<Name>Repository` interface (`<Name>ViewModelProvider`, `use<Name>State`, and `use<Name>Actions` on web) beside that feature's screen. When `logic` is `native`, `make gen` does not read a crate, and each app keeps the view model it wrote. Screens call that view model. Repository implementations stay in the same feature folder. `AppSecrets.swift` and `AppSecrets.kt` are built from `.env` and git-ignored. Never edit generated files: change the contract, `assets/`, or, when `logic` is `shared`, the Rust, then regenerate.

## 4. The loop

1. **Update the source of truth** (section 3).
2. **Regenerate** with `make gen` if contracts changed.
3. **Implement on each platform.** Before editing under `apps/<platform>/`, read `apps/<platform>/AGENTS.md`.
   - If you can run sub-agents in parallel, give each platform its own, with the spec path, the acceptance criteria IDs and what changed in contracts/. Only you, the lead, edit `spec/`, `contracts/`, PRODUCT.md and DESIGN.md; platform agents report gaps back to you.
   - Otherwise, do the platforms one after another.
4. **Compile while you edit** with `make build-<platform>` or `make run-<platform>`. `make build` compiles every app at the same time. These commands skip UI tests, Robolectric, and the production web build.
5. **Finish with `make check` once**, after the last edit. That is the test and lint gate. It builds the apps in contracts/app.json at the same time. Do not run it to see whether a screen compiles.
6. **Record** each platform's status in the feature's front matter, then run `make parity`.
7. **Report** one line per platform (done, partial or skipped, and why), the checks you ran, and any assumptions you made.

## 5. Keeping the apps aligned

- **Build from the spec, not by porting.** Don't translate another app's code. If you had to read another app's code to know how something should behave, the spec has a gap: fix the spec first.
- **Same names everywhere.** A feature `notes` is `NotesScreen`, `NotesViewModel` and `NotesRepository` in every app, in each app's notes feature folder. When `logic` is `shared`, `make gen` writes the view model and the repository interface from `NotesStore`. When `logic` is `native`, you write that view model in each app. The screen and the repository implementation live in that folder. One search finds each app.
- **Same IDs everywhere.** Test IDs (`notes.addButton`), storage keys and stored values match across apps.
- **Tests name acceptance criteria.** Put the ID (for example `AC-notes-2`) in each test's name, so `make parity` can show coverage.
- **Native, not identical.** Features, flows, data, copy and brand match. Navigation chrome, controls, gestures and system conventions follow each platform. DESIGN.md says which is which. How far layouts may diverge is Consistency above.
- **One feature at a time.** Finish a feature on every platform before starting the next, unless Consistency allows shipping one platform first.
- **Spec changes ripple.** If building one platform changes the spec, recheck the platforms you already did.
- **Notifications.** The starter ships `NotificationsRepository` with a local implementation and a remote one. Features `upsert` a row and set `deliverAt` when it should notify. The presenter shows an in-app banner while the app is on screen and an OS notification when it is not. Features do not talk to the notification center or a push provider themselves. See .geeknative/playbooks/notifications.md.
- **Product state follows `logic` in `contracts/app.json`.** When it is `native`, each app implements `<Name>ViewModel` (`use<Name>ViewModel` on web) beside `<Name>Screen`. It loads stored ids, applies the user's choice, and persists through `<Name>Repository`. Do not add `core/`. Do not call `geeknative import-api` or a capability SDK. Do not reimplement the same rule a second way in another file.
<!-- shared-logic:begin -->
- **Shared Rust.** When `logic` is `shared`, read `.geeknative/playbooks/logic.md` before writing `core/crates/modules/<name>`. Re-export it from `core/crates/app/src/lib.rs` with `pub use <name>::*`, then run `make gen`. Do not edit `core/bindings`, `Logic.swift`, `Logic.kt`, or `apps/web/src/generated/logic/`.
- **Use a package before writing device code.** When `logic` is `shared` and a feature needs a device API, run `geeknative packages` (or `make packages`). If a row matches, run `geeknative add-package <crate>` and call it from the feature crate. Do not call the platform API for a job a package already does. `add-package` links npm, Swift Package Manager, and Gradle, and adds the crate to the app and every feature. Do not edit `project.pbxproj`, `app/build.gradle.kts`, or `apps/web/package.json` for a package.
<!-- shared-logic:end -->
- **No backend yet.** Features read and write through a repository interface with local implementations (UserDefaults, DataStore, localStorage, in-memory, on-disk JSON). When a backend arrives, only the repositories change. Put the server address in `.env` as `GEEKNATIVE_PUBLIC_API_BASE_URL__<environment>`, one absolute URL per environment. When `logic` is `shared` and the user drops an OpenAPI 3.1 document, run `geeknative import-api <file>` (or `make import-api SPEC=<file>`). A `native` project does not call `import-api`. That writes `core/crates/services/src/api/endpoints/<segment>.rs` and `core/crates/services/src/api/dto/`, with a `pub async fn` per operation calling `crate::api::client`, and adds `pub use services::api;` to `core/crates/app/src/lib.rs`. Do not write those HTTP functions by hand. Then run `make gen`. Call the generated function from a repository only after `apiBaseUrl` is set. Do not add `contracts/api/`. Do not create `core/crates/sdk` unless a second consumer needs that client without this app's services. The rule is in `.geeknative/playbooks/logic.md`.
## 6. Ask or assume

Ask only when a wrong guess is expensive to undo: the data model, the navigation structure, deleting features or data, or anything irreversible. Otherwise pick the conventional option, note it under "Assumptions" in the spec (and in spec/decisions.md if it affects more than one feature), and mention it in your report.

## 7. Done means

- The docs and contracts describe the new behavior.
- `make gen` leaves no changes.
- Checks pass for every platform you touched. One agent confirms that with a single `make check`. A lead whose platform checks already passed after the last contract or logic edit confirms the specs with `make lint` instead of building again. Both catch stale statuses and an out-of-date spec/parity.md. A single-platform check does not.
- Each platform's status is recorded and spec/parity.md is current.
- Anything left undone is in your report, with the reason.

## Commands

| Command | What it does |
|---|---|
| `make doctor` | Checks the toolchains for the apps in contracts/app.json `platforms` (`make doctor FIX=1` installs what it can) |
| `make gen` | Regenerates app code from contracts/. When `logic` is `shared`, also compiles the `core/` workspace |
| `make font FAMILY="Open Sans"` | Switches the typeface of every app in this project to a Google Fonts family (`FAMILY=system` for each platform's own) |
| `make packages` | List capability packages in this checkout. If one matches the feature, install it instead of writing device code |
| `make add-package CRATE=geeknative-location` | Install the crate named by `make packages` (a crate in `packages/` is linked from disk) and run gen |
| `make build`, `make build-ios`, `make build-android`, `make build-web` | Compile without tests. iOS is the simulator, Android is one ABI, web type-checks only. Use this while editing |
| `make check` | Validates contracts, then builds and tests every app in contracts/app.json at the same time. The finish line, not the edit loop |
| `make check-ios`, `make check-android`, `make check-web` | One app; full logs go to .geeknative/logs/ |
| `make run-ios`, `make run-android`, `make run-web` | Builds and launches one app and streams its logs, including shared-logic errors with file, line, and a trace. A debug build also shows that report on screen (`HOT=1` or the `hot` goal on `run-ios` or `run-android` enables live UI hot reload; Make rejects `--hot`). Ctrl-C stops a native app |
| `make run-all` | Starts the web dev server and launches iOS or Android from the same terminal (`HOT=1` or the `hot` goal hot-reloads native apps; otherwise `r` rebuilds them. Make rejects `--hot`) |
| `make parity` | Updates spec/parity.md |
| `make pin` | For a project created from a geeknative checkout: moves it to a fresh snapshot of that checkout (`make doctor` says when there's a newer one) |
| `make upgrade` | Replaces framework files from the installed geeknative, merging ones you edited (`npx geeknative@latest upgrade` the first time) |
| `make migrate` | Applies/prepares pending project-owned migrations (`DRY_RUN=1` to preview). Agent-assisted work lands in `.geeknative/migrations/pending/MIGRATION.md`; mark done with `geeknative migrate --complete <id>`. Opt-in; restore the previous commit if you prefer the old project |
| `make lint` | Finds hardcoded text, test IDs no spec lists, centered titles, stale statuses and a stale parity.md (`make check` runs it too) |
| `npm run admin` | Starts the local notifications admin console (`http://localhost:4010`) to connect Firebase, view devices and send pushes |
| `npm run notify -- "Title" "Body"` | Sends a push notification to registered devices (`--platform`, `--token`, `--user`, or `--prune`) |

**Working from outside this folder.** Claude Code loads this project's hooks and platform agents (.claude/) only when the session starts in this folder. If yours started elsewhere (a parent folder, another repo), they aren't active: run `make gen` yourself after every contract edit, brief general-purpose agents with the platform's AGENTS.md, and rely on `make check`, which enforces the same rules as the hooks. Better: start the session in this folder.

Add `ENV=staging` (or another environment from `.env`) to `make build*`, `make check*` and `make run-*` to build that environment instead of the default.
<!-- geeknative:end -->

## Project rules

<!-- Your own rules go here. They override the defaults above, and geeknative upgrades never touch them. -->
