//! Log lines the host records. This crate does not write them.
pub trait Logger: Send + Sync {
    fn log(&self, level: String, message: String);
}
