/// Formats minor units (cents) with a currency symbol and two decimal places.
/// `currency(1299, "$")` is `$12.99`. A negative amount keeps the sign in front of the symbol.
pub fn currency(minor_units: i64, symbol: &str) -> String {
    let sign = if minor_units < 0 { "-" } else { "" };
    let absolute = minor_units.unsigned_abs();
    let major = absolute / 100;
    let minor = absolute % 100;
    format!("{sign}{symbol}{major}.{minor:02}")
}

/// `"1 note"` or `"3 notes"`. `count` of 1 uses `singular`.
pub fn pluralise(count: u64, singular: &str, plural: &str) -> String {
    let word = if count == 1 { singular } else { plural };
    format!("{count} {word}")
}

/// English relative phrase for a signed duration in seconds.
/// Negative is in the future (`in 5 minutes`). Zero is `just now`.
pub fn relative_time(seconds_from_now: i64) -> String {
    if seconds_from_now == 0 {
        return "just now".to_string();
    }
    let future = seconds_from_now < 0;
    let seconds = seconds_from_now.unsigned_abs();
    let (count, unit) = if seconds < 60 {
        (seconds, "second")
    } else if seconds < 3_600 {
        (seconds / 60, "minute")
    } else if seconds < 86_400 {
        (seconds / 3_600, "hour")
    } else {
        (seconds / 86_400, "day")
    };
    let word = plural_unit(count, unit);
    if future {
        format!("in {count} {word}")
    } else {
        format!("{count} {word} ago")
    }
}

fn plural_unit(count: u64, unit: &str) -> String {
    if count == 1 { unit.to_string() } else { format!("{unit}s") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn currency_keeps_two_decimals_and_the_sign() {
        assert_eq!(currency(1299, "$"), "$12.99");
        assert_eq!(currency(5, "$"), "$0.05");
        assert_eq!(currency(-1299, "€"), "-€12.99");
        assert_eq!(currency(0, "$"), "$0.00");
    }

    #[test]
    fn pluralise_uses_singular_only_for_one() {
        assert_eq!(pluralise(1, "note", "notes"), "1 note");
        assert_eq!(pluralise(0, "note", "notes"), "0 notes");
        assert_eq!(pluralise(2, "note", "notes"), "2 notes");
    }

    #[test]
    fn relative_time_picks_a_unit() {
        assert_eq!(relative_time(0), "just now");
        assert_eq!(relative_time(5), "5 seconds ago");
        assert_eq!(relative_time(60), "1 minute ago");
        assert_eq!(relative_time(3_600), "1 hour ago");
        assert_eq!(relative_time(86_400 * 2), "2 days ago");
        assert_eq!(relative_time(-300), "in 5 minutes");
    }
}
