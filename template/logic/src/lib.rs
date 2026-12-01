//! Shared business rules and models for this app.
//!
//! Put a calculation, a validation, or a model here when iOS, Android, and web
//! must get the same answer. A `pub` function, struct, or enum is exported.
//! A private item or a `pub(crate)` item stays in Rust.
//!
//! Screens, navigation, and storage stay in the apps. A repository calls the
//! generated function, then stores the result.
//!
//! Run `make gen` after changing this file. It writes `glue.rs`, `Logic.kt`,
//! `Logic.swift`, and the web binding. Do not edit those files.
//!
//! A public function can use `bool`, `i32`, `i64`, `f64`, `String`, an `&str`
//! argument, `Option`, `Vec`, a struct or enum defined in this file, and
//! `Result` whose error is a `pub` enum in this file.

#[cfg(not(target_arch = "wasm32"))]
uniffi::setup_scaffolding!();
mod glue;
