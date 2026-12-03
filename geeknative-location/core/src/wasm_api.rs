//! Browser bindings. Geolocation stays in TypeScript. This only runs the engine.

use wasm_bindgen::prelude::*;

use crate::{handle_json, reset_json, take_events_json};

#[wasm_bindgen(js_name = locationHandle)]
pub fn location_handle(input: String) -> String {
    handle_json(&input)
}

#[wasm_bindgen(js_name = locationTakeEvents)]
pub fn location_take_events() -> String {
    take_events_json()
}

#[wasm_bindgen(js_name = locationReset)]
pub fn location_reset() -> String {
    reset_json()
}
