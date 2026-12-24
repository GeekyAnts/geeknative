# Playbook: switch shared Rust and separate apps

`contracts/app.json` `logic` is `shared` or `native`. Do not edit that field by hand. Run `geeknative logic shared` or `geeknative logic native`. The command moves the crate, the bindings, and Settings. It does not translate other features.

When `.geeknative/logic-previous/` exists, port every saved feature, then delete that folder in the same change. Do not commit it. Settings itself is already switched.

## To shared

For each saved view model under `.geeknative/logic-previous/`:

1. Write `core/crates/modules/<name>`. Export `<Name>State`, `<Name>Action`, `<Name>Effect`, `<Name>Step`, `<Name>Store`, `<name>_load`, and `<name>_reduce`. `load` interprets stored input. `reduce` is the only place a user event changes state. `<Name>Store` keeps the snapshot: `new` calls `load`, and `dispatch` calls `reduce` and returns `<Name>Step`.
2. Re-export the crate from `core/crates/app/src/lib.rs` (`pub use <name>::*`). Add the crate to the workspace members and to the app crate's dependencies.
3. Run `make gen`. It replaces `<Name>ViewModel` in each app. Do not keep a second reducer in Swift, Kotlin, or TypeScript.

## To native

For each saved Rust module under `.geeknative/logic-previous/`:

1. Write `<Name>ViewModel` in every app listed in `contracts/app.json` `platforms`, beside `<Name>Screen`. Web exports `use<Name>ViewModel`. The repository keeps the same name, `<Name>Repository`.
2. The view model loads stored ids, applies the user's choice, and persists through the repository. The same names and the same stored ids on every app.
3. Do not add `core/`. Do not call `geeknative import-api` or a capability SDK.

## Writing a shared feature

Read this before adding `core/crates/modules/<name>`. `make gen` writes the bridges, the bindings, and `<Name>ViewModel` plus the `<Name>Repository` interface beside the screen. Do not edit `core/bindings`, `Logic.swift`, `Logic.kt`, `apps/web/src/generated/logic/`, or a generated view model.

For a feature `<name>`, export these as `pub` items from `core/crates/modules/<name>`, and re-export the crate from `core/crates/app/src/lib.rs` (`pub use <name>::*`):

- `<Name>State`, `<Name>Action`, `<Name>Effect`, `<Name>Step`, `<Name>Store`
- `<name>_load` and `<name>_reduce`

`load` interprets stored input. `reduce` is the only place a user event changes state. Both are pure and synchronous. `<Name>Store` keeps the current snapshot: private fields, `new` calls `load`, `state` returns the snapshot, and `dispatch` calls `reduce` and returns `<Name>Step`. Effects are the only outputs that cause I/O or navigation. The view model copies each field from `step.state` after `dispatch`, writes a field only when that value changed, matches on `step.effects`, and calls the repository or the router. It does not compute the next state. On web, screens wrap with `<Name>ViewModelProvider`, read fields with `use<Name>State(selector)`, and send actions with `use<Name>Actions()`.

Screens render `State` and send `Action`. Repositories stay the storage boundary and store raw values. Rust never touches UserDefaults, DataStore, or localStorage. Strings, tokens, and icons stay in `contracts/`. Rust returns ids.

Types that can cross are `bool`, `i32`, `i64`, `f64`, `String`, `Option`, `Vec`, and structs or enums defined in the feature crate. Enum variants are unit or named fields. `&str` is only a direct function argument. Put the public items in `model.rs` or `view_models/<screen>.rs` and `pub use` them from `lib.rs`. `make gen` sees that re-export at the crate root. A `pub mod` is exported under its module path. Helpers stay private or `pub(crate)`.

Do not add a second reducer in Swift, Kotlin, or TypeScript. The store is the one object the SDK exports (`new`, `state`, `dispatch`). Do not add callbacks, async methods, or a process-global store. One screen owns the store. A second screen that needs the same snapshot receives that object. It does not call `new` again. If a rule cannot be expressed as `load`, `reduce`, and that store, change the spec.

A panic, and an `SdkError` from `sdk::http`, `sdk::storage`, or a plugin, is printed in the terminal that ran `make run-ios`, `make run-android`, `make run-web`, or `make run-all`. The report names the error, the Rust file and line, and a trace. A debug build also shows that report in a dismissible panel. Return a hand-built error with `sdk::fail(err)` so the report includes the call site. A hot rebuild that fails prints a `build:` report in that same terminal and, when the previous app is still on screen, in the panel. The first native build has no app yet, so its report is only in the terminal. `make run` installs the hook. `cargo test` does not. Release builds do not show the panel.

Shared HTTP and realtime calls can be `pub async fn` in a `pub mod`, including modules written by `geeknative import-api`. On web, build a data-carrying action with its generated factory (for example `selectAppearance`), because that bridge cannot construct one. The same function is available from Kotlin, Swift, and JavaScript, with a camelCase name (`settings_load` becomes `settingsLoad`).

Platform tests name every `AC-*` and assert against the generated functions. The transition table is tested in the Rust crate. Native chrome stays native.

## Where Rust goes

This layout is for `logic: shared`. A `native` project does not add `core/`. Copy `crates/modules/settings`.

| It is | It goes in |
|---|---|
| A pure function with no I/O, used by two or more modules | `core/crates/shared` |
| A pure function used by one module | `core/crates/modules/<name>/src/utils.rs`. Move it to `shared` when a second module needs it |
| A call to your backend | `core/crates/services/src/api/endpoints` and `core/crates/services/src/api/dto`, written by `geeknative import-api` |
| Long-lived infrastructure | `core/crates/services/src/session`, `sync`, `cache`, or `events`. Add the module when a feature needs that job. `http` and `storage` are generated |
| Something that needs the OS | A trait in `core/crates/platform`. `HostHttp` and `HostStorage` are the installed pipes. `SecureStore`, `FileSystem`, `Clock`, `Logger`, `Analytics`, and `DeviceInfo` are the other host traits. Do not hand-edit `platform/src/lib.rs`. A new OS capability is a capability package, or a change to the emitter, because the glue has to export it |
| Business rules, domain types, and the state machine | `core/crates/modules/<name>` |
| Wiring | `core/crates/app` |
| The Swift, Kotlin, and TypeScript facade | `core/bindings`. It depends only on `app` |

A module crate uses these files. Do not leave the ones you are not using empty.

- `model.rs` holds domain types (`Appearance`, not a DTO).
- `view_models/<screen>.rs` holds `<Name>State`, `<Name>Action`, `<Name>Effect`, `<Name>Step`, `<Name>Store`, `<name>_load`, and `<name>_reduce`. One screen owns one store. `make gen` still writes `<Name>ViewModel` beside that screen. This file is the state machine, not a second Swift, Kotlin, or React view model.
- `repository.rs` is the in-crate port. The live repository is the one `make gen` writes beside the screen. Rust never touches UserDefaults, DataStore, or localStorage.
- `service.rs` is a rule shared by more than one view model in this module.
- `utils.rs` is a helper only this module needs.
- `tests/` holds the transition tests.

Dependency rules:

- `shared` depends on nothing.
- `platform` depends on `shared`.
- `services` depends on `shared` and `platform`. Inside it, `api` uses `http`, and `api` returns DTOs, never domain types.
- A module depends on `services`, `platform`, and `shared`. Modules never import each other. Anything they share comes through `services` (`session`, `events`) or is injected by `app`.
- `app` depends on the other crates. `bindings` depends only on `app`.

Do not create `crates/sdk` to tidy the tree. Move `services/src/api` there only when a second consumer needs that client without this app's services: a CLI, a server, external tests, or another developer. An `import-api` run does not by itself extract it. When you do extract it, put an `HttpTransport` trait in `shared` so the SDK crate depends on `shared`, not on `services`.

## Device APIs

When a feature needs a device API, run `geeknative packages` (or `make packages`) and use the crate it names. `geeknative add-package <crate>` writes `contracts/packages.json`, adds the id to `contracts/app.json` `sdks`, and links the package for the apps this project maintains. Call it from the feature crate (`geeknative_camera::capture_photo`). `add-package` adds that crate to the app and to every feature, and adds `geeknative-sdk-core` to `core/crates/services`. Do not call `AVFoundation`, CameraX, `navigator.mediaDevices`, `CLLocationManager`, `LocationManager`, or `navigator.geolocation` for a job a package already does. Write a `native-module` only when `geeknative packages` has no match.

Mock with `sdk::plugin::install_mock_plugin("location", ...)` in Rust and `LogicSdk.registerPlugin` / `registerLogicPlugin` in the apps. A `native` project cannot install packages. Switch with `geeknative logic shared` first when the feature needs one.
