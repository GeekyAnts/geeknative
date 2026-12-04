//! C ABI used by the Android and iOS packages. Each client owns one engine.

use std::ffi::{CStr, CString};
use std::os::raw::c_char;

use crate::Engine;

fn input_text(input: *const c_char) -> String {
    if input.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(input) }.to_string_lossy().into_owned()
}

fn output_text(text: String) -> *mut c_char {
    CString::new(text).unwrap_or_else(|_| CString::new("[]").expect("empty json")).into_raw()
}

fn engine_mut<'a>(ptr: *mut Engine) -> Option<&'a mut Engine> {
    if ptr.is_null() {
        None
    } else {
        Some(unsafe { &mut *ptr })
    }
}

#[no_mangle]
pub extern "C" fn geeknative_location_new() -> *mut Engine {
    Box::into_raw(Box::new(Engine::new()))
}

#[no_mangle]
pub extern "C" fn geeknative_location_handle(engine: *mut Engine, input: *const c_char) -> *mut c_char {
    let Some(engine) = engine_mut(engine) else {
        return output_text("[]".into());
    };
    output_text(engine.handle_json(&input_text(input)))
}

#[no_mangle]
pub extern "C" fn geeknative_location_take_events(engine: *mut Engine) -> *mut c_char {
    let Some(engine) = engine_mut(engine) else {
        return output_text("[]".into());
    };
    output_text(engine.take_events_json())
}

#[no_mangle]
pub extern "C" fn geeknative_location_free(engine: *mut Engine) {
    if !engine.is_null() {
        unsafe { drop(Box::from_raw(engine)) }
    }
}

#[no_mangle]
pub extern "C" fn geeknative_location_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe { drop(CString::from_raw(ptr)) }
    }
}
