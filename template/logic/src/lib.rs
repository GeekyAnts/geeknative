//! Shared business rules and models.
//!
//! `geeknative gen` exports every `pub` function, struct, and enum in this file.
//! Keep helpers private or `pub(crate)`. Screens and storage stay in the apps.

/// A greeting the three apps can show.
pub struct Greeting {
    pub name: String,
    pub enthusiastic: bool,
}

/// How loud a greeting is.
pub enum Tone {
    Plain,
    Loud,
}

/// Optional extra text on a greeting.
pub enum Detail {
    None,
    Note { text: String },
}

/// Why a shared rule refused its input.
#[derive(Debug)]
pub enum LogicError {
    Empty,
}

/// Greeting used by the cross-platform proof. The caller blocks until this returns.
pub fn format_greeting(name: &str) -> String {
    format!("Hello, {name}")
}

/// Builds a greeting from the shared model.
pub fn greet(greeting: Greeting) -> String {
    if greeting.enthusiastic {
        format!("Hello, {}!", greeting.name)
    } else {
        format!("Hello, {}", greeting.name)
    }
}

/// Returns the names unchanged. Exercises `Vec` across the boundary.
pub fn labels(names: Vec<String>) -> Vec<String> {
    names
}

/// Returns the name, or an empty string when it is missing.
pub fn optional_name(name: Option<String>) -> String {
    name.unwrap_or_default()
}

/// A stable label for a tone.
pub fn tone_label(tone: Tone) -> String {
    match tone {
        Tone::Plain => "plain".into(),
        Tone::Loud => "loud".into(),
    }
}

/// The note text, or an empty string.
pub fn detail_text(detail: Detail) -> String {
    match detail {
        Detail::None => String::new(),
        Detail::Note { text } => text,
    }
}

/// Refuses an empty name.
pub fn require_name(name: &str) -> Result<String, LogicError> {
    if name.is_empty() {
        Err(LogicError::Empty)
    } else {
        Ok(format!("Hello, {name}"))
    }
}

#[cfg(not(target_arch = "wasm32"))]
uniffi::setup_scaffolding!();
mod glue;
