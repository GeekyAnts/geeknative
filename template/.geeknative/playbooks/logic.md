# Playbook: switch shared Rust and separate apps

`contracts/app.json` `logic` is `shared` or `native`. Do not edit that field by hand. Run `geeknative logic shared` or `geeknative logic native`. The command moves the crate, the bindings, and Settings. It does not translate other features.

When `.geeknative/logic-previous/` exists, port every saved feature, then delete that folder in the same change. Do not commit it. Settings itself is already switched.

## To shared

For each saved view model under `.geeknative/logic-previous/`:

1. Write `core/crates/modules/<name>`. Export `<Name>State`, `<Name>Action`, `<Name>Effect`, `<Name>Step`, `<Name>Store`, `<name>_load`, and `<name>_reduce`. `load` interprets stored input. `reduce` is the only place a user event changes state. `<Name>Store` keeps the snapshot: `new` calls `load`, and `dispatch` calls `reduce` and returns the effects.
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

`load` interprets stored input. `reduce` is the only place a user event changes state. Both are pure and synchronous. `<Name>Store` keeps the current snapshot: private fields, `new` calls `load`, `state` returns the snapshot, and `dispatch` calls `reduce` and returns the effects. Effects are the only outputs that cause I/O or navigation. The view model copies `state()` into its observable after `dispatch`, matches on the effects, and calls the repository or the router. It does not compute the next state.

Screens render `State` and send `Action`. Repositories stay the storage boundary and store raw values. Rust never touches UserDefaults, DataStore, or localStorage. Strings, tokens, and icons stay in `contracts/`. Rust returns ids.

Types that can cross are `bool`, `i32`, `i64`, `f64`, `String`, `Option`, `Vec`, and structs or enums defined in the feature file or a `pub mod`. Enum variants are unit or named fields. `&str` is only a direct function argument. A `pub use` in `lib.rs` of a module declared there is exported at the crate root. A `pub mod` is exported under its module path. Helpers stay private or `pub(crate)`.

Do not add a second reducer in Swift, Kotlin, or TypeScript. The store is the one object the SDK exports (`new`, `state`, `dispatch`). Do not add callbacks, async methods, or a process-global store. One screen owns the store. A second screen that needs the same snapshot receives that object. It does not call `new` again. If a rule cannot be expressed as `load`, `reduce`, and that store, change the spec.

Shared HTTP and realtime calls can be `pub async fn` in a `pub mod`, including modules written by `geeknative import-api`. On web, build a data-carrying action with its generated factory (for example `selectAppearance`), because that bridge cannot construct one. The same function is available from Kotlin, Swift, and JavaScript, with a camelCase name (`settings_load` becomes `settingsLoad`).

Platform tests name every `AC-*` and assert against the generated functions. The transition table is tested in the Rust crate. Native chrome stays native.

## Device APIs

When a feature needs a device API, run `geeknative packages` (or `make packages`) and use the crate it names. `geeknative add-package <crate>` writes `contracts/packages.json`, adds the id to `contracts/app.json` `sdks`, and links the package for the apps this project maintains. Call it from the feature crate (`geeknative_camera::capture_photo`). `add-package` adds that crate to the app and to every feature, and adds `geeknative-sdk-core` to `core/crates/services`. Do not call `AVFoundation`, CameraX, `navigator.mediaDevices`, `CLLocationManager`, `LocationManager`, or `navigator.geolocation` for a job a package already does. Write a `native-module` only when `geeknative packages` has no match.

Mock with `sdk::plugin::install_mock_plugin("location", ...)` in Rust and `LogicSdk.registerPlugin` / `registerLogicPlugin` in the apps. A `native` project cannot install packages. Switch with `geeknative logic shared` first when the feature needs one.
