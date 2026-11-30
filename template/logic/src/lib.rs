//! Shared business logic. Platforms call these functions synchronously.
//!
//! `ffi` is the UniFFI facade for Kotlin and Swift. `wasm` is the wasm-bindgen
//! facade for JavaScript. Neither facade holds behavior; both must export the
//! same names. UI, storage, and permissions stay in the apps.

/// Greeting used by the cross-platform proof. The caller blocks until this returns.
pub fn format_greeting(name: &str) -> String {
    format!("Hello, {name}")
}

#[cfg(not(target_arch = "wasm32"))]
uniffi::setup_scaffolding!();

#[cfg(not(target_arch = "wasm32"))]
mod ffi;

#[cfg(target_arch = "wasm32")]
mod wasm;
