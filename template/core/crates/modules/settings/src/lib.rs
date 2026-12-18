//! Settings. The app crate re-exports this crate so `make gen` can see it.
//!
//! `model` is the domain type. `view_models` is the state machine for each screen.
//! `repository` is the stored-id port. `service` is the rule shared by that screen.
//! `utils` is private to this module.

mod model;
mod repository;
mod service;
mod utils;
mod view_models;

pub use model::{appearance_id, appearance_options, Appearance};
pub use service::appearance_is_dark;
pub use view_models::settings::{
    select_appearance, settings_load, settings_reduce, SettingsAction, SettingsEffect, SettingsState, SettingsStep,
    SettingsStore,
};
