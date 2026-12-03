//! C ABI used by the Android and iOS packages. The host frees every returned string.

use std::ffi::{CStr, CString};
use std::os::raw::c_char;

use crate::{handle_json, reset_json, take_events_json};

fn input_text(input: *const c_char) -> String {
    if input.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(input) }.to_string_lossy().into_owned()
}

fn output_text(text: String) -> *mut c_char {
    CString::new(text).unwrap_or_else(|_| CString::new("[]").expect("empty json")).into_raw()
}

#[no_mangle]
pub extern "C" fn geeknative_location_handle(input: *const c_char) -> *mut c_char {
    output_text(handle_json(&input_text(input)))
}

#[no_mangle]
pub extern "C" fn geeknative_location_take_events() -> *mut c_char {
    output_text(take_events_json())
}

#[no_mangle]
pub extern "C" fn geeknative_location_reset() -> *mut c_char {
    output_text(reset_json())
}

#[no_mangle]
pub extern "C" fn geeknative_location_free(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe { drop(CString::from_raw(ptr)) }
    }
}
