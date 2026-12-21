//! Files the host reads and writes. This crate does not perform I/O.
use super::BoxFuture;

pub trait FileSystem: Send + Sync {
    fn read(&self, path: String) -> BoxFuture<'_, Result<Vec<u8>, String>>;
    fn write(&self, path: String, bytes: Vec<u8>) -> BoxFuture<'_, Result<(), String>>;
    fn remove(&self, path: String) -> BoxFuture<'_, Result<(), String>>;
}
