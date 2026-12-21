/// `min` and `max` count Unicode scalar values, inclusive.
pub fn has_length(value: &str, min: usize, max: usize) -> bool {
    let len = value.chars().count();
    len >= min && len <= max
}

/// A practical address check: one `@`, a local part, and a domain with a dot.
/// This is not a full RFC parser.
pub fn is_email(value: &str) -> bool {
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    if local.is_empty() || local.contains('@') || domain.contains('@') {
        return false;
    }
    let Some((name, tld)) = domain.rsplit_once('.') else {
        return false;
    };
    !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with('.')
        && tld.len() >= 2
        && local.chars().all(|c| !c.is_whitespace())
        && domain.chars().all(|c| !c.is_whitespace())
}

/// Allows a leading `+`, then digits, spaces, or dashes. 8 to 15 digits.
pub fn is_phone(value: &str) -> bool {
    let trimmed = value.trim();
    let digits = trimmed.strip_prefix('+').unwrap_or(trimmed);
    if digits.is_empty() || digits.chars().any(|c| !(c.is_ascii_digit() || c == ' ' || c == '-')) {
        return false;
    }
    let count = digits.chars().filter(|c| c.is_ascii_digit()).count();
    (8..=15).contains(&count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn length_uses_characters() {
        assert!(has_length("éé", 2, 2));
        assert!(!has_length("ab", 3, 4));
        assert!(has_length("abcd", 1, 4));
    }

    #[test]
    fn email_requires_a_dotted_domain() {
        assert!(is_email("a@b.co"));
        assert!(!is_email("a@b"));
        assert!(!is_email("a@@b.co"));
        assert!(!is_email("@b.co"));
        assert!(!is_email("a @b.co"));
    }

    #[test]
    fn phone_counts_digits() {
        assert!(is_phone("+1 415-555-0130"));
        assert!(!is_phone("123"));
        assert!(!is_phone("abcdefgh"));
        assert!(!is_phone("+1234567890123456"));
    }
}
