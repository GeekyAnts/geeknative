//! Pure helpers shared by two or more modules. No I/O and no domain types.
//! A helper that only one module needs stays in that module until a second module uses it.

mod error;
mod ext;
mod format;
mod id;
mod time;
mod validation;

pub use error::{AppError, Result};
pub use ext::{StringExt, VecExt};
pub use format::{currency, pluralise, relative_time};
pub use id::Id;
pub use time::{seconds_between, CivilDate};
pub use validation::{has_length, is_email, is_phone};
