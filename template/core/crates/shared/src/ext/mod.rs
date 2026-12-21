/// String helpers with no allocation beyond what the caller asks for.
pub trait StringExt {
    /// Trimmed text, or `None` when only whitespace remains.
    fn trim_to_none(&self) -> Option<&str>;
}

impl StringExt for str {
    fn trim_to_none(&self) -> Option<&str> {
        let trimmed = self.trim();
        if trimmed.is_empty() { None } else { Some(trimmed) }
    }
}

impl StringExt for String {
    fn trim_to_none(&self) -> Option<&str> {
        self.as_str().trim_to_none()
    }
}

/// Collection helpers that do not assume an order beyond what `Vec` already has.
pub trait VecExt<T> {
    /// The only element, when the vector's length is 1.
    fn only(&self) -> Option<&T>;
}

impl<T> VecExt<T> for Vec<T> {
    fn only(&self) -> Option<&T> {
        match self.as_slice() {
            [item] => Some(item),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trim_to_none_drops_blank_text() {
        assert_eq!("  hi  ".trim_to_none(), Some("hi"));
        assert_eq!("   ".trim_to_none(), None);
        assert_eq!(String::from(" x ").trim_to_none(), Some("x"));
    }

    #[test]
    fn only_requires_one_element() {
        assert_eq!(vec![7].only(), Some(&7));
        assert_eq!(Vec::<i32>::new().only(), None);
        assert_eq!(vec![1, 2].only(), None);
    }
}
