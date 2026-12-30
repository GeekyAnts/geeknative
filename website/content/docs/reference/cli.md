---
title: CLI
description: Every geeknative command and option, and the make targets that wrap them.
---

The `geeknative` CLI is a dev dependency of every project. Inside a project you normally use it through `make`. Run it directly with `npx geeknative <command>`.

```text
geeknative <command>

  create <folder>      Create a project. Options: --name "My App" --id com.acme.myapp --platforms ios,android,web --logic native|shared --consistency <strict|adapted> --no-install --no-git
  add <platforms>      Add apps left out at create: ios, android, web (comma-separated)
  logic <native|shared> Switch product state. native keeps it in each app. shared keeps the Rust crate.
  import-api [file]    Write core/crates/services/src/api Rust (client, endpoints, dto, error) from a dropped OpenAPI 3.1 document
  native-module <fn>   Scaffold a native function across iOS, Android, Web and core/crates/app/src/native/<fn>_native_module.rs
  gen [platforms]      Regenerate platform code from contracts/. Options: --active --check
  font <family>        Switch the shared typeface: a Google Fonts family ("Open Sans") or system
  check [targets]      Verify contracts, then build and test. Targets: all (default), contracts, ios, android, web
  doctor [--fix]       Check Xcode, the Android SDK and Node; --fix installs what it can
  parity               Update spec/parity.md from feature specs and tests
  run <platform>       Build and launch: ios (simulator), android (emulator or device), web (dev server), all (web plus keys)
                       (--hot enables live UI hot reload for ios, android, or all)
  dev                  Same as run all: web stays up, and keys launch iOS and Android
  pin                  Pin the project to a fresh snapshot of the geeknative checkout it came from
  upgrade              Replace framework files from this CLI; merge ones you edited. Options: --dry-run --force --no-install
  version              Print the version
```

`geeknative help` (or `-h`) prints this list, and `-v` prints the version. Every command except `create` and `version` works from anywhere inside a project: it walks up from the current folder to the one containing `contracts/app.json`.

## create

```sh
npm create geeknative@latest <folder> -- [--name "My App"] [--id com.acme.myapp] [--platforms ios,web] [--logic native|shared] [--consistency <strict|adapted>] [--no-install] [--no-git]
npx geeknative@latest create <folder> [options]
```

| Option | Default | Description |
|---|---|---|
| `--name` | The folder name in title case (`my-app` becomes "My App") | The app's display name |
| `--id` | `com.example.<folder name without dashes>` | Bundle ID on iOS, application ID on Android |
| `--platforms` | All three, or a checkbox prompt in a terminal | Comma-separated `ios`, `android`, and `web`. At least one. |
| `--logic` | `native` outside a terminal, or a prompt in a terminal | `native` or `shared`. `native` keeps product state in each app and leaves out `logic/`. `shared` keeps the Rust crate. |
| `--consistency` | `adapted` | Cross-platform consistency (`strict` or `adapted`) |
| `--no-install` | | Skip `npm install` |
| `--no-git` | | Skip `git init` and the first commit |
| `--link` | | Only when running from a geeknative checkout: depend on the checkout itself instead of a snapshot of it (see below) |

In a terminal, with no `--platforms`, `create` asks which apps you will maintain. All three start selected. Up and down move the cursor, space toggles the highlighted app, and enter confirms. Any non-empty set is valid. Enter with nothing selected asks again. Ctrl-C exits without creating the folder. Scripts and CI are not a terminal, so they keep all three unless you pass `--platforms`.

In a terminal, with no `--logic`, `create` then asks where product state lives. The cursor starts on "Separate on each app". Up and down move, and enter confirms. Ctrl-C exits without creating the folder. Scripts and CI get `native` unless you pass `--logic shared`.

`create`:

1. checks that the folder doesn't exist or is empty, and that the name, ID, platform list, and logic mode are valid;
2. copies the template, then removes `apps/<platform>` and that platform's agent for anything you did not select. When `logic` is `native`, it also removes `logic/` and the Rust bindings, then copies a Settings starter into each app you kept;
3. writes the name, ID, consistency, `platforms`, and `logic` to `contracts/app.json`, and the folder name to `package.json` (the web workspace is omitted when web is not selected);
4. runs `gen` and `parity`, and writes `.geeknative/lock.json`;
5. writes `apps/android/local.properties` when Android is selected and an Android SDK is found;
6. runs `npm install`, then `git init` and a first commit (unless you passed `--no-install` or `--no-git`).

A project created from npm depends on `geeknative` at `^<version>`. A project created from a git checkout of geeknative (`node packages/geeknative/bin/geeknative.js create ...`) is pinned to a snapshot of that checkout: `create` packs it into `.geeknative/geeknative-<version>-<commit>.tgz` (with `-dirty` if the checkout had uncommitted changes) and depends on that file, so switching the checkout to another branch never changes the project. Commit the tarball with the project. With `--link`, the project depends on the checkout folder instead and follows whatever branch is checked out there, which is useful only while working on geeknative itself.

## add

```sh
npx geeknative add android
npx geeknative add ios,web
```

Copies an app that `create` left out back from this CLI's template, and adds it to `contracts/app.json` `platforms`. The copied app is the starter, Home and Settings. Features you added after create are marked `planned` on the new app until they are built there. Packages already listed in `contracts/packages.json` are linked into the new app, and web runs `npm install` when a package is already installed. `gen` and `parity` run so the new app gets generated code and a column in `spec/parity.md`.

README, PRODUCT.md, and DESIGN.md are updated only when they still match what `create` wrote. An edited file is left as it is. The managed block of AGENTS.md is replaced from the template and then trimmed to the project's apps. Text under Project rules stays.

Naming an app the project already has fails before anything is written.

## logic

```sh
npx geeknative logic shared
npx geeknative logic native
```

Switches `contracts/app.json` `logic` after create. `shared` puts the template workspace back when `core/Cargo.toml` is missing, restores the host files `make gen` does not write, and generates Settings from `core/crates/modules/settings`. `native` removes the workspace and the Rust bindings, then copies the Settings starter into each app the project maintains.

A host file is restored only when it is missing or still matches the native starter. An edited `AppContainer` is left as it is. Switching to the mode the project already uses fails before anything is written. Switching to `native` while `"sdks"` is set also fails: those calls live in `core/`.

Settings moves with the command. Other features are copied to `.geeknative/logic-previous/`. Follow `.geeknative/playbooks/logic.md` to port them, then delete that folder. Do not commit it.

## gen

```sh
npx geeknative gen                                           # or: make gen
npx geeknative gen [ios | android | web ...] [--active] [--check]
```

Validates every contract and `assets/`, writes the generated files that changed, and deletes generated files that are no longer produced (for example, after removing a locale or a photo). It lists the files it changed. Invalid contracts and invalid icons fail with a message naming the file. See [Contracts](/docs/reference/contracts/) and [Project structure](/docs/concepts/project-structure/).

`assets/` is the source for photos, video, PDFs and the app icon. There is no manifest. `make gen` copies `images/`, `videos/` and `documents/` into each app unchanged and names them on `AppAssets`. Photos are `.png`, `.jpg`, `.jpeg` or `.webp`. Video is `.mp4` or `.mov`. Documents are `.pdf`. Files sit directly in those folders, named in lowercase words separated by hyphens, such as `logo.png` or `empty-state.png`. `Logo.png` and `empty_state.png` fail. A hyphen becomes the property, so `empty-state.png` is `AppAssets.images.emptyState`. On iOS the copies are flat files named with the folder, such as `images-logo.png`, because the app bundle keeps resources by file name. `assets/icon.png` (a square PNG, 1024 or larger) becomes the iOS app icon, the Android launcher icons, a 512 Play Store image and `apps/web/public/favicon.ico`. Those images are written on the machine that runs `make gen` and are git-ignored. The icon catalog and the adaptive icon XML are committed. Optional `assets/android/foreground.png` and `background.png` (square, 432 or larger) are the adaptive icon layers. `monochrome.png` is the themed icon, and only when those two exist. Fonts stay in `contracts/fonts`. There is no splash file.

A missing `icon.png` does not fail the build. If `assets/` exists without it, `make gen` warns and leaves the current app icon in place. Adaptive layers without the master icon fail. A file that is not a square PNG of the required size fails.

Commands that run `gen` quietly (`create`, `add`, `run`, and the others) still print one line when it starts and one line when it finishes. They do not list every file. The slow steps are named as they run: preparing the logic bridge, `cargo test`, `cargo build` (and `cargo build (<target>)` for a native library), generating Swift or Kotlin bindings, installing wasm-bindgen the first time it is missing, and `npm install` after adding a package. The first cargo build, the first npm install, and the first wasm-bindgen install say how long to allow.

When `logic` is `shared` and the project has `core/Cargo.toml`, `make gen` publishes the app crate's public API to each app in `contracts/app.json` `platforms`: Android (`Logic.kt`), iOS (`Logic.swift`), and web (`apps/web/src/generated/logic/`, including the `.wasm`). App libraries compile with Cargo's release profile. `cargo test` stays on the debug profile. The first release compile takes longer than a debug build. Later gens reuse that cache. It prints how long each Rust step took (prepare, tests, the host library, Kotlin and Swift bindings, WebAssembly, and each native library). When those sources and the generated bindings are unchanged, it prints `up to date` and skips the compile. `make gen` does not run the Rust tests. `make check` runs them when this Rust input hash has not passed yet, and skips them once it has. A native library that has not been built yet still compiles. When the Rust inputs and the generated sources still match, only that missing slice is compiled. The wasm-bindgen CLI is installed once, in a cache shared by every project, and reused while its version matches. Compiled dependencies are cached by `core/Cargo.lock` and the Rust compiler, outside the project, and one build uses that cache at a time. A `native` project skips the workspace even if `core/` is still on disk. A `shared` project with no `core/Cargo.toml` is told to restore it. `make gen ios`, `make gen android`, or `make gen web` refreshes bindings for that app only and leaves the other apps' bindings in place. `make gen ios` or `make gen android` also compiles every native slice for that platform (both iOS libraries, or all three Android ABIs). Passing `--active` to `geeknative gen ios` or `geeknative gen android` compiles only the active slice (the iOS simulator library, or the Android ABI that `check` uses) instead of every target. `make check` and `make run-ios` compile the simulator library only. `make check` and `make run-android` compile the ABI of the connected device, or the first emulator, or arm64 on Apple Silicon and x86_64 elsewhere. Naming an app that `platforms` leaves out fails before anything is written.

## import-api

```sh
npx geeknative import-api openapi.json          # or: make import-api SPEC=openapi.json
npx geeknative import-api ./api-slices/         # a directory of task files
npx geeknative import-api                       # reads openapi.json, then contracts/openapi.json
```

Reads an OpenAPI 3.1 document and writes the HTTP calls as Rust under `core/crates/services/src/api/`. The first path segment becomes the module (`/stories/{id}` lands in `endpoints/stories.rs`). A schema used by more than one module goes in `dto/common.rs`. Each operation becomes a `pub async fn` that calls `crate::api::client`. The command adds `pub mod api;` to the services crate and `pub use services::api;` to `core/crates/app/src/lib.rs` when they are missing. The JSON is the input for this command only. Afterward the Rust is the source, and `make gen` exports it. Set `GEEKNATIVE_PUBLIC_API_BASE_URL__<environment>` in `.env` before a repository calls the function. The project needs `"logic": "shared"` and a `core/` workspace. A task-file directory holds one JSON file per task, with `paths` and `components.schemas` only.

Files built from `.env` (`AppSecrets.swift` and `AppSecrets.kt`) are always written, even by `check`, and are never compared, because they are not committed. If `.env` lacks a declared key, `gen` prints a warning.

## native-module

```sh
npx geeknative native-module vibrate             # or: make native-module NAME=vibrate
npx geeknative native-module get-battery-level
```

Scaffolds a custom native function across all platforms and registers it in `contracts/native-modules.json`. The command:

1. adds a `pub async fn <snake_name>(payload_json: &str) -> Result<String, SdkError>` to `core/crates/app/src/native/<snake_name>_native_module.rs` (calling `services::plugin::invoke_raw("native", "<snake_name>", payload_json)`), lists it in `core/crates/app/src/native/mod.rs` (`pub mod <snake_name>_native_module;`), and declares `pub mod native;` in `core/crates/app/src/lib.rs`;
2. creates a user-owned skeleton file on each platform present in the project:
   - iOS: `apps/ios/App/Native/<PascalName>NativeModule.swift`
   - Android: `apps/android/app/src/main/kotlin/app/nativemodules/<PascalName>NativeModule.kt`
   - Web: `apps/web/src/native/<camelName>NativeModule.ts`
3. runs `gen` so `AppSdks` (`AppSdks.swift`, `AppSdks.kt`, `generated/sdks.ts`) automatically registers and dispatches the function under the `"native"` plugin namespace.

Other Rust in the app crate can call `crate::native::<snake_name>(payload_json).await` directly, and `cargo test` can mock it with `services::plugin::install_mock_plugin("native", ...)`.

## packages

```sh
npx geeknative packages
make packages
```

Lists the capability packages this CLI can see: each module id, crate name, and the first sentence of that package's README. In a checkout of this repo that is the `packages/` directory. A project created from that checkout sees the same directory while the checkout path recorded in the snapshot is still on disk.

When a feature needs a device API, install the matching row with `add-package` instead of writing the platform API in the app.

## add-package

```sh
npx geeknative add-package geeknative-location
make add-package CRATE=geeknative-location
```

Installs a capability package into a project whose `logic` is `shared`. The argument is a crate name from this checkout (`geeknative-location`, `geeknative-image-picker`, `geeknative-image-manipulator`), an npm name, or a path to a directory that contains `geeknative.module.json`.

The command writes:

- `contracts/packages.json` and `"sdks"` in `contracts/app.json`. A package found on disk also records `local.package` and `local.sdkCore`, paths relative to the app root.
- the package crate on `core/crates/app/Cargo.toml` and on every feature crate under `core/crates/modules/`. `geeknative-sdk-core` is added to `core/crates/services/Cargo.toml`. A local package uses `path`; a published package uses the crates.io version. `make gen` writes the app and services lines again.
- the npm dependency in `apps/web/package.json` when `web` is in `platforms` (a `file:` link when the package was found on disk, otherwise the version)
- `apps/android/geeknative.packages.gradle.kts` when `android` is in `platforms` (`implementation(project(...))` locally, the Maven coordinate when published) and, for a local package, an include in `settings.gradle.kts`
- `apps/ios/GeeknativePackages/Package.swift` when `ios` is in `platforms` (a package path locally, the Git URL and version when published)

`contracts/packages.json` still records every registry coordinate, including apps this project does not include yet. `geeknative add` links those coordinates into an app you add later.

It then runs `gen`. `AppSdks` registers the package id and calls the linked host. App Rust calls the crate, for example `geeknative_location::get_current_location`. The crate and the app must depend on the same `geeknative-sdk-core` version. A mismatch is refused.

`native-module` is for a function that lives in one app. `add-package` is for a package that ships on crates.io, npm, Swift Package Manager, and Maven.

## font

```sh
npx geeknative font "Open Sans"   # or: make font FAMILY="Open Sans"
npx geeknative font system        # or: make font FAMILY=system
```

Switches the typeface of all three apps. For a Google Fonts family it downloads one TrueType file per weight the type scale uses into `contracts/fonts/`, checks that each file really is that family and weight, fetches the license text next to them, rewrites the `font` block of `contracts/tokens.json` (and nothing else in the file), removes the previous family's files, and runs `gen`. `system` removes the files and goes back to each platform's own font.

Any family on [Google Fonts](https://fonts.google.com) works; a name it doesn't have fails with a message. For a font that isn't there, copy its `.ttf` or `.otf` files into `contracts/fonts/` and list them under `font.files` yourself. See [Contracts](/docs/reference/contracts/#tokensjson).

## build

```sh
npx geeknative build [all | ios | android | web ...]   # or: make build, make build-ios, ...
```

Compiles the apps you are editing. It does not run tests. `ios` is `xcodebuild build` for the simulator, with previews and the index store off. `android` is `./gradlew :app:assembleDebug`, so Robolectric does not run. `web` is the type-check (`tsr generate` and `tsc`) and skips Vitest and `vite build`. With shared logic, iOS compiles the simulator library and Android compiles the one ABI `run` would install. `make check` is still the finish line: it tests, lints, and compiles those same slices.

## check

```sh
npx geeknative check [all | contracts | ios | android | web ...]   # or: make check, make check-ios, ...
```

Always validates the contracts first and fails if generated files are out of date. A shared-logic project prints the Rust step timings before the app builds. `all` means every app in `contracts/app.json` `platforms`. Naming an app that list leaves out fails before a build starts. Then it runs [`lint`](#lint): for every selected app with a full `check`, with the spec rules too, or only for the app you name (`check ios`). Then it builds and tests the requested apps at the same time. While iOS, Android, and web build, each progress line names its app (compiling, linking, running tests, type-checking) and a line every 8 seconds names the app and the time so far. That line starts before the tool has printed a phase, so the wait before the first compile line is visible. On a terminal the heartbeat stays on one line. A check of several apps appends a line per app instead, so they do not overwrite each other. `run` rewrites one line while a simulator or emulator boots and while it builds. Piped output and `NO_COLOR` always append. If a tool prints nothing for 24 seconds, the line says so and points at the log. Output that is not a build phase, such as Gradle configuration, is not treated as silence. When they finish, it prints one result line per app, in platform order. Full output goes to `.geeknative/logs/<platform>.log`, and that path is printed when the build starts, not only when it fails. On failure, the most relevant lines are printed (up to 25). Cargo output from `gen` is appended to `.geeknative/logs/logic.log`, and that path is printed on the cargo line. The exit code is 1 if anything failed.
| Target | What runs |
|---|---|
| `ios` | `xcodebuild test` for the `App` scheme on an iPhone simulator, with derived data in `apps/ios/.build/` and parallel testing off, so it runs on the simulator itself instead of booting a copy. That build sets `ENABLE_PREVIEWS=NO` and `COMPILER_INDEX_STORE_ENABLE=NO`. Opening the project in Xcode still previews and indexes. macOS only. |
| `android` | `./gradlew :app:testDebugUnitTest :app:assembleDebug` in `apps/android`. Writes `local.properties` if it's missing. |
| `web` | `npm run check` in `apps/web`: route generation and `tsc`, then Vitest, then a production build. Needs `npm install` first. |
| `contracts` | Only the contract validation. |

To build another environment, set `GEEKNATIVE_ENV` (or pass `ENV=staging` to `make`). iOS gets `APP_ENVIRONMENT=<name>`, Android gets `-PappEnvironment=<name>`, and the web build gets `VITE_APP_ENVIRONMENT=<name>`. A name `.env` doesn't declare is an error. The web build also gets the values in `.env`, so server code can read `process.env`.

The simulator is the one named in `GEEKNATIVE_IOS_SIMULATOR` (a name or UDID) if set, otherwise an iPhone on the newest installed iOS runtime, preferring one that's already booted. An older booted simulator is never picked on its own, so every run uses the same iOS version.

## doctor

```sh
npx geeknative doctor [--fix]   # or: make doctor, make doctor FIX=1
```

| Check | Passes when | `--fix` |
|---|---|---|
| node | Node 22 or later | |
| deps | `node_modules/` exists | Runs `npm ci` when `package-lock.json` matches `package.json`, otherwise `npm install` |
| geeknative | Says where the CLI comes from: npm, a pinned snapshot, or a checkout. A live link to a checkout is a warning, naming the branch and commit it's on now. If `.geeknative/lock.json` is from an older version, it warns to run `npx geeknative@latest upgrade`. | Pins the project to a snapshot of that checkout and runs `npm install` |
| contracts | Contracts are valid and generated files are current | |
| xcode | Xcode 26 or later (macOS only). Skipped when iOS is not in `platforms`. | |
| simulator | An iPhone simulator is available | |
| java | A JDK can start Gradle | |
| android | An Android SDK is found (and `local.properties` is written). Skipped when Android is not in `platforms`. | |
| env | Every public and secret key in `.env` has a value. This is a warning, not a failure, and is skipped when none are declared. | Copies `.env.example` to `.env` if there is no `.env` |
| firebase | `.firebase/service-account.json` exists, plus the Firebase config file for each app in `platforms` (`GoogleService-Info.plist`, `google-services.json`, `apps/web/.env.local`). A warning only: the apps still build and run without Firebase, and `npm run admin` connects it when ready. See [Notifications](/docs/concepts/notifications/#connecting-firebase). | |
| platform | The Android API level the app compiles against (37) is installed | Accepts the SDK licenses and installs it with `sdkmanager` |
| rust | `cargo` is on `PATH` when `logic` is `shared`. A `native` project skips this | |
| rust-targets | The Rust targets for this project's apps are installed (iOS slices on macOS, the Android ABIs, and `wasm32-unknown-unknown` for web) | Runs `rustup target add` for the missing ones |
| wasm-bindgen | The wasm-bindgen CLI matching this GeekNative version is installed, when the project includes web. Missing is a warning | Installs that CLI into the shared cache |
| gradle | Not checked. Skipped when Android is not in `platforms` | Downloads the Gradle distribution. When JDK 21 is not cached yet, also runs a Gradle help task so Gradle downloads it |

It ends with the number of problems found and exits with 1 if there were any.

## parity

```sh
npx geeknative parity   # or: make parity
```

Writes `spec/parity.md` from the feature specs and the tests, and prints each feature's status and untested criteria. See [Specs and parity](/docs/concepts/specs-and-parity/).

## lint

```sh
npx geeknative lint [ios | android | web ...]   # or: make lint (make check runs it too)
```

With no arguments it checks every app's code and the specs. Name apps to check only their code, as `make check-<platform>` does.

Finds what builds and tests can't: places where the code breaks a rule from AGENTS.md or DESIGN.md, and spec bookkeeping nobody updated. Errors make the exit code 1.

| Rule | Level | Finds |
|---|---|---|
| `text` | Error | User-facing text written in code instead of `contracts/strings`: `Text("Total")`, `Button("…")`, `.navigationTitle("…")` and `.accessibilityLabel("…")` on iOS; `Text("…")` and `contentDescription = "…"` on Android; text between JSX tags, string children and `aria-label`, `placeholder`, `title` and `alt` attributes on the web. Text composed around values counts too (`"\(name) × \(count)"`); a value alone (`"\(count)"`) and emoji don't. |
| `test-id` | Error | A test ID in app code that no spec lists in its "Test IDs" section: set directly (`accessibilityIdentifier`, `testTag`, `data-testid`) or passed to a helper (`testID:` on iOS, `testTag =` on Android, `testId=` on the web). `<placeholder>` parts of a listed ID match any value. |
| `test-id` | Warning | A listed test ID that an app whose status is `done` never uses. A spec can exempt a platform that can't carry the ID: `` `calendar.monthTitle` (not on iOS): ... `` |
| `title` | Error | A centered screen title: `.navigationBarTitleDisplayMode(.inline)` on iOS, `CenterAlignedTopAppBar` on Android. Titles are leading-aligned on every platform. |
| `width` | Error | A web screen (`*Screen.tsx`) whose outer element caps its width (`max-w-*`) without centering it (`mx-auto`). Wrap the screen in `Page` instead. |
| `status` | Error | A platform still `planned` although its tests name the feature's criteria. A warning for `in-progress` with every criterion covered. Fixed in `spec/` by whoever owns the specs. |
| `consistency` | Error | A feature spec marks a platform `n/a` while `contracts/app.json` `consistency` is `strict`. |
| `parity` | Error | `spec/parity.md` doesn't match the specs and tests. Run `make parity`. |
| `platforms` | Warning | Uncommitted changes touch some apps but not the others, the same reminder the Claude Code stop hook gives |

It skips generated code, tests, and the body of each iOS `#Preview` block and Android `@Preview` function (code around them is still checked). The web text rules look at `.tsx` files only. To keep a line on purpose (a sheet with the system's inline title, say), add a comment containing `geeknative-ignore` to it or to the line above.

## pin

```sh
npx geeknative pin   # or: make pin
```

For a project created from a geeknative checkout, which is pinned to a snapshot of it (see [create](#create)). Packs the checkout the project came from, as it is now, into `.geeknative/`, points `package.json` at the new snapshot, deletes the old one and runs `npm install`. Each snapshot records its checkout, branch and commit, so `pin` finds the checkout on its own, and `make doctor` warns when the checkout has moved past the snapshot. Run `make gen` and `make check` afterwards. A project that uses geeknative from npm updates with `npm install --save-dev geeknative@latest` instead. To also replace framework files, run [`upgrade`](#upgrade).

## upgrade

```sh
npx geeknative@latest upgrade            # first time, or to take a newer CLI
npx geeknative upgrade                   # after the project depends on that CLI
npx geeknative upgrade --dry-run
npx geeknative upgrade --force           # take incoming files on conflict
# or: make upgrade   DRY_RUN=1   FORCE=1
```

Replaces **framework-owned** files from the CLI you are running. Project docs, specs, contracts, app code and the Project rules sections of AGENTS.md are never touched. Generated files are rebuilt with `gen` after a clean apply.

The first run of an older project must use `npx geeknative@latest upgrade`, because the command lives in the new package. After that, `make upgrade` works.

For each managed file and AGENTS.md / CLAUDE.md block, it compares three hashes from `.geeknative/lock.json` (what create installed), the file on disk, and this CLI's template:

| Disk vs lock vs incoming | What happens |
|---|---|
| Incoming matches disk | Skipped |
| Disk still matches the lock, incoming differs | Replaced |
| Incoming still matches the lock, you edited disk | Kept |
| Both sides changed | Three-way merge (`git merge-file`) using the previous template as base |
| New in this release | Copied in |
| Removed from the framework, and you never edited it | Deleted (the managed block is stripped from AGENTS.md, the file stays) |

The previous template comes from the project's snapshot tarball, `node_modules/geeknative` when that install still matches `lock.json`, or `npm pack geeknative@<lock version>`. If a merge needs a base and none is found, or `git merge-file` conflicts, the project file is left as it is, incoming content is written next to it as `<path>.geeknative-new`, and the exit code is 1. The next `upgrade` keeps that file when the sibling is still there, deletes the sibling, and records the incoming hashes. `--force` writes the incoming file instead. `--dry-run` prints the plan and writes nothing.

On success it rewrites `.geeknative/lock.json` with this CLI's version and the incoming hashes (so your local edits are still seen as edits next time), then:

- a project that depends on geeknative from npm gets `^<version>` and `npm install`;
- a project pinned to a checkout snapshot is [pinned](#pin) again when you run upgrade from that checkout, including when only the CLI changed and the version number is the same. Framework files that already match still count as up to date.

`--no-install` skips `npm install`. Conflicts skip the lock rewrite, the dependency bump and `gen`, so you can fix `*.geeknative-new` and run upgrade again.

On success (and when the project is already current), upgrade announces any pending [migrations](#migrate). It does not run them.

## migrate

```sh
npx geeknative migrate
npx geeknative migrate --dry-run
npx geeknative migrate --status
npx geeknative migrate --complete <id>
# or: make migrate   DRY_RUN=1
```

Applies **project-owned** catch-up for the versions between `.geeknative/lock.json` and this CLI. Specs, contracts, docs and app code can change here; framework files stay with [`upgrade`](#upgrade). geeknative never invokes Cursor, Claude, Gemini, or any other agent.

| Kind | What happens |
|---|---|
| Scripted | A deterministic transform edits project files (for example a new spec format). Fail closed if a file does not match the expected shape. Marked **completed** when `run()` succeeds. |
| Agent-assisted | Writes structured instructions to `.geeknative/migrations/pending/MIGRATION.md` (objective, platforms, required changes, validation). Marked **prepared** only. You ask an agent to apply the file, then run `--complete <id>`. |

Status on the lockfile:

| Status | Meaning |
|---|---|
| `pending` | Known to this CLI, not prepared and not completed |
| `prepared` | Instructions are in `MIGRATION.md`; listed in `lock.migrationsPrepared` |
| `completed` | Listed in `lock.migrations`. Scripted reach this automatically; agent-assisted only via `--complete` |

Rules:

- Requires `.geeknative/lock.json`. Apply and prepare need a **clean** git working tree. `--status` and `--complete` do not.
- `--dry-run` prints the plan and writes nothing (including no `MIGRATION.md` and no lock changes).
- `--status` prints every migration for this CLI version and its status.
- `--complete <id>` is for agent-assisted ids only. It moves the id to `lock.migrations`, drops it from `migrationsPrepared`, and refreshes or removes `MIGRATION.md`.
- Generating instructions never marks a migration completed.
- Never creates a git commit. Prefer the old project? Restore the previous commit, including the lockfile.
- Fresh `create` marks every known migration as completed, so new projects have nothing to catch up.
- Upgrade preserves `migrations` and `migrationsPrepared` when it rewrites hashes.

When a scripted migration regenerates contracts, `migrate` runs `gen` once at the end.

## run

```sh
npx geeknative run ios | android | web | all   # or: make run-ios, make run-android, make run-web, make run-all
npx geeknative run ios --hot                   # or: make run-ios HOT=1, or make run-ios hot
npx geeknative run android --hot               # or: make run-android HOT=1, or make run-android hot
npx geeknative run all --hot                   # or: make run-all HOT=1, or make run-all hot
npx geeknative dev --hot                       # same as run all --hot
```

| Platform | What happens |
|---|---|
| `ios` | Boots the chosen simulator if needed, opens Simulator, builds, installs and launches the app by its bundle ID. Stays attached and prints the app's logs, including `logic:` reports with the Rust file, line, and trace. A debug build shows the same report in a panel on the app. Ctrl-C stops the app. With `--hot`, builds into `.build/DerivedDataHot` with interposable symbols, launches with `InjectionLite` watching `apps/ios/App`, and streams reload logs until Ctrl-C. A failed hot rebuild prints a `build:` report and shows it on the app that is still running. |
| `android` | Uses a connected device or running emulator. If there's none, it starts the first emulator from `emulator -list-avds` and waits for it to boot. Then `./gradlew :app:installDebug` and launches `app.MainActivity`. Stays attached and prints `logic:` reports and Android fatals from Logcat. A debug build shows the same report in a panel on the app. Ctrl-C stops the app and leaves the emulator running. With `--hot`, enables `dev.thuat.hotreload` for that session, attaches the JVMTI agent (API 26 or later, 4 KB and 16 KB page-size images), and watches `apps/android/app/src/main` until Ctrl-C. A failed reinstall prints a `build:` report and shows it on the app that is still running. |
| `web` | Starts the TanStack Start dev server at `http://localhost:3000`, with the values in `.env` available to server code. A shared-logic panic or `SdkError` in the browser is printed in that terminal and shown in a panel on the page. Vite's own overlay still covers TypeScript and React compile errors. |
| `all` | Starts that same web server and stays open. Keys launch the other apps. `dev` is the same command. With `--hot`, `i` and `a` start the native hot-reload sessions in the background, and `q` stops them with the web server. |

`run` runs `gen` first, so a launch never uses stale generated code or an old `.env`. For shared logic, iOS compiles the simulator library only and Android compiles the one ABI it will install. `make check` compiles those same slices. `make gen ios` and `make gen android` still compile every slice. It takes `GEEKNATIVE_ENV` the same way `check` does. The iOS build sets `ENABLE_PREVIEWS=NO` and `COMPILER_INDEX_STORE_ENABLE=NO`, as `check` and `build` do.

`--hot` works for `ios`, `android`, and `all`. `run web --hot` is an error because the web dev server already hot-reloads. On iOS, edits inside SwiftUI `body` methods marked with `@ObserveInjection` and `.enableInjection()` reload in place. `InjectionLite` watches `apps/ios/App` only, so test sources stay out of the session. New Swift files, `.xcstrings`, `.xcassets`, and `Info.plist` trigger an incremental rebuild, reinstall, and relaunch. On Android, composable body edits reload in place and keep `remember` state. When an edit adds methods or classes (`JVMTI` cannot redefine those), or when `res/` or `AndroidManifest.xml` changes, the session installs the debug app again and reattaches the agent. Gradle dependency changes still need a full `run android`. `run all --hot` keeps the web server in the foreground. `i` and `a` start those same native sessions in the background, and `r` restarts a session that is already running. `q` stops the web server and the native watchers.

`run all` needs a terminal. Piped input fails with a message, because the keys cannot be read. Web output is prefixed with `web`. iOS and Android builds log to `.geeknative/logs/` and run one at a time. Pressing a key while a build is already going prints "already building".

Boot, install and launch wait in the background, so quit and web output keep working while a simulator or emulator starts. `a`, `i` and `r` still wait their turn.

| Key | What it does |
|---|---|
| `a` | Build, install and launch Android. Logic errors from that app are prefixed with `android`. |
| `i` | Build, install and launch iOS. App logs, including logic errors, are prefixed with `ios`. |
| `r` | Web hot-reloads on its own, so this restarts web only if it has exited. iOS and Android that you already launched in this session are rebuilt, reinstalled and relaunched. With `--hot`, that restarts their hot-reload sessions. |
| `w` | Restart the web dev server. Also offered if web exits on its own. |
| `c` | Clear the screen and print the menu again. |
| `?` | Print the menu. |
| `q` or Ctrl-C | Stop the web server and exit. With `--hot`, this also stops the native watchers. The Android emulator keeps running, as it does after `run android`. |

## make targets

The project's Makefile includes `.geeknative/framework.mk`:

| Target | Runs |
|---|---|
| `make` or `make help` | Lists the targets |
| `make doctor` | `geeknative doctor` (`FIX=1` adds `--fix`) |
| `make gen` | `geeknative gen` |
| `make import-api SPEC=openapi.json` | `geeknative import-api openapi.json` |
| `make native-module NAME=vibrate` | `geeknative native-module vibrate` |
| `make add-package CRATE=geeknative-location` | `geeknative add-package geeknative-location` |
| `make font FAMILY="Open Sans"` | `geeknative font "Open Sans"` |
| `make build`, `build-ios`, `build-android`, `build-web` | `geeknative build` (compile only, no tests) |
| `make check` | `geeknative check all` (every app in `contracts/app.json` `platforms`) |
| `make check-contracts` | `geeknative check contracts` |
| `make check-ios`, `check-android`, `check-web` | `geeknative check <platform>` |
| `make pin` | `geeknative pin` |
| `make upgrade` | `geeknative upgrade` (`DRY_RUN=1` adds `--dry-run`, `FORCE=1` adds `--force`) |
| `make parity` | `geeknative parity` |
| `make lint` | `geeknative lint` |
| `make lint-ios`, `lint-android`, `lint-web` | `geeknative lint <platform>` |
| `make run-ios`, `run-android`, `run-web` | `geeknative run <platform>` (`HOT=1`, or the `hot` goal, on `run-ios` or `run-android` adds `--hot`) |
| `make run-all` | `geeknative run all` (`HOT=1` or the `hot` goal adds `--hot`; same as `geeknative dev`) |

Make treats `--hot` as its own option and exits before it reads the Makefile. Use `make run-android HOT=1` or `make run-android hot`. The same forms work for `run-ios` and `run-all`.

Add `ENV=<name>` to a `build`, `check` or `run` target to set `GEEKNATIVE_ENV` for it, for example `make check-ios ENV=staging`.

Add your own targets to the root Makefile, below the `include` line.

## Environment variables

| Variable | Effect |
|---|---|
| `GEEKNATIVE_ENV` | The environment `check` and `run` build: a name discovered from `.env` (`development`, `staging`, and `production`, plus any extra suffix). Unset, debug builds use `development`. |
| `GEEKNATIVE_IOS_SIMULATOR` | The simulator to build, test and run on (name or UDID) |
| `NO_COLOR` | Turns off colored output |
| `ANDROID_HOME`, `ANDROID_SDK_ROOT` | Where to find the Android SDK |
