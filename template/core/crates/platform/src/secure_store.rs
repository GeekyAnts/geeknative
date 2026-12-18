//! Secret values the host keeps in the keychain or keystore. This crate does not perform I/O.
use super::BoxFuture;

pub trait SecureStore: Send + Sync {
    fn get(&self, key: String) -> BoxFuture<'_, Result<Option<String>, String>>;
    fn set(&self, key: String, value: String) -> BoxFuture<'_, Result<(), String>>;
    fn remove(&self, key: String) -> BoxFuture<'_, Result<(), String>>;
}
