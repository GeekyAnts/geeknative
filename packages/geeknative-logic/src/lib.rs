//! Scanner and shim generator for the shared business-logic SDK.
//!
//! Application crates stay plain Rust. This package reads `lib.rs` and writes
//! the UniFFI and wasm-bindgen crate that `geeknative gen` compiles.

mod abi;
mod emit;
mod scan;

pub use abi::Abi;
pub use emit::write_shim;
pub use scan::scan_file;

pub const SDK_VERSION: &str = env!("CARGO_PKG_VERSION");
