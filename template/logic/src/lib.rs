//! Shared business rules and models for this app.
//!
//! Put a calculation, validation, async workflow, or model here (or in a
//! `pub mod <task>;` submodule) when iOS, Android, and web must get the same
//! answer. A `pub` function (`fn` or `async fn`), struct, or enum is exported.
//! A private item, `mod <internal>;`, or `pub(crate)` item stays in Rust.
//!
//! Screens, navigation, and storage stay in the apps. A repository calls the
//! generated function, then stores the result.
//!
//! Run `make gen` after changing Rust in `logic/src/`. It writes `glue.rs`,
//! `Logic.kt`, `Logic.swift`, and the web binding. Do not edit those files.
//!
//! A public function can be sync or `async` and use `bool`, `i32`, `i64`,
//! `f64`, `String`, an `&str` argument, `Option`, `Vec`, a `pub` struct or
//! enum in `logic/src/`, and `Result` whose error is a `pub` enum in `logic/src/`.

#[cfg(not(target_arch = "wasm32"))]
uniffi::setup_scaffolding!();
pub mod sdk;
mod glue;
