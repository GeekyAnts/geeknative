use std::fmt;

/// A failure a feature can show or recover from. No I/O and no platform types.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AppError {
    Invalid { message: String },
    NotFound { message: String },
    Unavailable { message: String },
}

/// Result alias for [`AppError`].
pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::Invalid { message: message.into() }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::NotFound { message: message.into() }
    }

    pub fn unavailable(message: impl Into<String>) -> Self {
        Self::Unavailable { message: message.into() }
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid { message } | Self::NotFound { message } | Self::Unavailable { message } => {
                f.write_str(message)
            }
        }
    }
}

impl std::error::Error for AppError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_is_the_message() {
        let error = AppError::invalid("email is not valid");
        assert_eq!(error.to_string(), "email is not valid");
    }
}
