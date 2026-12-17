# Playbook: switch shared Rust and separate apps

`contracts/app.json` `logic` is `shared` or `native`. Do not edit that field by hand. Run `geeknative logic shared` or `geeknative logic native`. The command moves the crate, the bindings, and Settings. It does not translate other features.

When `.geeknative/logic-previous/` exists, port every saved feature, then delete that folder in the same change. Do not commit it. Settings itself is already switched.

## To shared

For each saved view model under `.geeknative/logic-previous/`:

1. Write `logic/src/<name>_logic.rs`. Export `<Name>State`, `<Name>Action`, `<Name>Effect`, `<Name>Step`, `<Name>Store`, `<name>_load`, and `<name>_reduce`. `load` interprets stored input. `reduce` is the only place a user event changes state. `<Name>Store` keeps the snapshot: `new` calls `load`, and `dispatch` calls `reduce` and returns the effects.
2. Re-export the module from `logic/src/lib.rs` (`mod <name>_logic; pub use <name>_logic::*`).
3. Run `make gen`. It replaces `<Name>ViewModel` in each app. Do not keep a second reducer in Swift, Kotlin, or TypeScript.

## To native

For each saved Rust module under `.geeknative/logic-previous/logic/src/`:

1. Write `<Name>ViewModel` in every app listed in `contracts/app.json` `platforms`, beside `<Name>Screen`. Web exports `use<Name>ViewModel`. The repository keeps the same name, `<Name>Repository`.
2. The view model loads stored ids, applies the user's choice, and persists through the repository. The same names and the same stored ids on every app.
3. Do not add `logic/`. Do not call `geeknative import-api` or a capability SDK.
