//! The host clock. This crate does not read the time itself.
pub trait Clock: Send + Sync {
    fn now_unix_ms(&self) -> i64;
}
