//! Device facts the host supplies. This crate does not query the OS.
pub trait DeviceInfo: Send + Sync {
    fn platform(&self) -> String;
    fn app_version(&self) -> String;
}
