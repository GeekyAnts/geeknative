//! Browser bindings. Geolocation stays in TypeScript. Each client owns one engine.

use wasm_bindgen::prelude::*;

use crate::Engine;

fn engine(ptr: u32) -> Option<&'static mut Engine> {
    if ptr == 0 {
        None
    } else {
        Some(unsafe { &mut *(ptr as *mut Engine) })
    }
}

#[wasm_bindgen(js_name = locationNew)]
pub fn location_new() -> u32 {
    Box::into_raw(Box::new(Engine::new())) as u32
}

#[wasm_bindgen(js_name = locationHandle)]
pub fn location_handle(ptr: u32, input: String) -> String {
    engine(ptr).map(|engine| engine.handle_json(&input)).unwrap_or_else(|| "[]".into())
}

#[wasm_bindgen(js_name = locationTakeEvents)]
pub fn location_take_events(ptr: u32) -> String {
    engine(ptr).map(|engine| engine.take_events_json()).unwrap_or_else(|| "[]".into())
}

#[wasm_bindgen(js_name = locationFree)]
pub fn location_free(ptr: u32) {
    if ptr != 0 {
        unsafe { drop(Box::from_raw(ptr as *mut Engine)) }
    }
}
