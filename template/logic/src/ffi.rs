//! UniFFI facade. Wrappers only; behavior lives in the crate root.
//! Synchronous exports: the calling Kotlin or Swift thread waits for the return.

#[uniffi::export]
pub fn format_greeting(name: String) -> String {
    crate::format_greeting(&name)
}
