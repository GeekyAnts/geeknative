//! Product state and other shared rules for this app.
//!
//! Each feature lives in `core/crates/app/src/<name>_logic.rs`. This file declares the module
//! and re-exports it (`mod settings_logic; pub use settings_logic::*;`). `make gen` exports
//! the `pub` items that reach this crate root. The crate still builds one
//! library for iOS, Android, and web. Shared HTTP, realtime, and capability
//! calls can also live in a `pub mod <task>;` as a `pub` function or
//! `pub async fn`.
//!
//! A feature file exports `<Name>State`, `<Name>Action`, `<Name>Effect`,
//! `<Name>Step`, `<Name>Store`, `<name>_load`, and `<name>_reduce`. `load`
//! interprets stored input. `reduce` is the only place a user event changes
//! state. Both are pure. `<Name>Store` keeps the current snapshot: `new` calls
//! `load`, `dispatch` calls `reduce` and returns the effects. `make gen` writes
//! the view model next to that feature's screen. The view model copies
//! `state()` and performs the effects. It does not compute the next state.
//!
//! Screens, navigation chrome, and storage stay in the apps. `make gen` also
//! writes the repository interface: one read per `new` argument, one method per
//! effect. Implementations store the raw values an effect names. Strings,
//! tokens, and icons stay in contracts. Helpers in a feature file stay private
//! or `pub(crate)`. A `pub` item that this file does not re-export stays off
//! the bridge.
//!
//! Run `make gen` after changing Rust in `core/crates/app/src/`. It writes `glue.rs`,
//! `Logic.kt`, `Logic.swift`, the web binding, and each store's view model.
//! Do not edit those files.
//!
//! A public function can be sync or `async` and use `bool`, `i32`, `i64`,
//! `f64`, `String`, an `&str` argument, `Option`, `Vec`, a `pub` struct or
//! enum re-exported here or declared in a `pub mod`, and `Result` whose error
//! is a `pub` enum in `core/crates/app/src/` or `SdkError`. Enum variants are unit or
//! named fields. On web, build a data-carrying action with its factory
//! (`select_appearance`), because the bridge cannot construct one.
//!
//! A store is a `pub` struct with private fields. Export `new(...) -> Self`,
//! `state`, and `dispatch`. `make gen` lowers it to an object. Callbacks and
//! async methods stay on the app side.

mod settings_logic;
pub use settings_logic::*;

#[cfg(not(target_arch = "wasm32"))]
uniffi::setup_scaffolding!();
pub mod sdk {
    pub use services::*;
}
mod glue;
