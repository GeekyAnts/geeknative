use std::fmt;
use std::marker::PhantomData;

use crate::{AppError, Result};

/// A non-empty identifier tagged with the type it belongs to.
/// `Id<Note>` and `Id<User>` are different types. `T` is never stored.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct Id<T> {
    raw: String,
    _kind: PhantomData<fn() -> T>,
}

impl<T> Id<T> {
    /// Rejects an empty id and an id that contains whitespace.
    pub fn new(raw: impl Into<String>) -> Result<Self> {
        let raw = raw.into();
        if raw.is_empty() || raw.chars().any(char::is_whitespace) {
            return Err(AppError::invalid("id is empty"));
        }
        Ok(Self { raw, _kind: PhantomData })
    }

    pub fn as_str(&self) -> &str {
        &self.raw
    }
}

impl<T> fmt::Debug for Id<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_tuple("Id").field(&self.raw).finish()
    }
}

impl<T> fmt::Display for Id<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.raw)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Note;

    #[test]
    fn rejects_blank_ids() {
        assert!(Id::<Note>::new("").is_err());
        assert!(Id::<Note>::new("  ").is_err());
        assert!(Id::<Note>::new("a b").is_err());
    }

    #[test]
    fn keeps_the_raw_value() {
        let id = Id::<Note>::new("note_1").unwrap();
        assert_eq!(id.as_str(), "note_1");
        assert_eq!(id.to_string(), "note_1");
    }
}
