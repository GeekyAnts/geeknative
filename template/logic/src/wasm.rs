//! wasm-bindgen facade. Wrappers only; behavior lives in the crate root.
//! Synchronous exports: the calling JavaScript thread waits for the return.

use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn format_greeting(name: &str) -> String {
    crate::format_greeting(name)
}
