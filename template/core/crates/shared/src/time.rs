use crate::{AppError, Result};

/// A calendar date. This crate does not read the clock.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct CivilDate {
    pub year: i32,
    pub month: u8,
    pub day: u8,
}

impl CivilDate {
    pub fn new(year: i32, month: u8, day: u8) -> Result<Self> {
        if !is_valid(year, month, day) {
            return Err(AppError::invalid("date is not valid"));
        }
        Ok(Self { year, month, day })
    }

    /// Parses `YYYY-MM-DD` with a four-digit year and zero-padded month and day.
    pub fn parse(value: &str) -> Result<Self> {
        let mut parts = value.split('-');
        let year_text = parts.next().unwrap_or("");
        let month_text = parts.next().unwrap_or("");
        let day_text = parts.next().unwrap_or("");
        if parts.next().is_some() || year_text.len() != 4 || month_text.len() != 2 || day_text.len() != 2 {
            return Err(AppError::invalid("date is not valid"));
        }
        let year = year_text.parse::<i32>().map_err(|_| AppError::invalid("date is not valid"))?;
        let month = month_text.parse::<u8>().map_err(|_| AppError::invalid("date is not valid"))?;
        let day = day_text.parse::<u8>().map_err(|_| AppError::invalid("date is not valid"))?;
        Self::new(year, month, day)
    }
}

/// Whole seconds from `earlier_unix` to `later_unix`. Negative when `later_unix` is first.
pub fn seconds_between(earlier_unix: i64, later_unix: i64) -> i64 {
    later_unix.saturating_sub(earlier_unix)
}

fn is_valid(year: i32, month: u8, day: u8) -> bool {
    let max = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap(year) => 29,
        2 => 28,
        _ => return false,
    };
    (1..=max).contains(&day)
}

fn is_leap(year: i32) -> bool {
    let divisible = |n: i32| year % n == 0;
    divisible(4) && (!divisible(100) || divisible(400))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_real_date_and_rejects_the_rest() {
        assert_eq!(CivilDate::parse("2024-02-29").unwrap(), CivilDate { year: 2024, month: 2, day: 29 });
        assert!(CivilDate::parse("2023-02-29").is_err());
        assert!(CivilDate::parse("2024-13-01").is_err());
        assert!(CivilDate::parse("2024-1-1").is_err());
        assert!(CivilDate::parse("nope").is_err());
    }

    #[test]
    fn seconds_between_subtracts() {
        assert_eq!(seconds_between(10, 25), 15);
        assert_eq!(seconds_between(25, 10), -15);
    }
}
