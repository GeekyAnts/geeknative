//! Product state and other shared rules for this app.
//!
//! A feature's state is a `pub` `<Name>State`, `<Name>Action`, `<Name>Effect`,
//! and `<Name>Step`, plus `<name>_load` and `<name>_reduce`, written at the
//! crate root. `load` interprets stored input. `reduce` is the only place a
//! user event changes state. Both are pure. `<Name>Store` keeps the current
//! snapshot: `new` calls `load`, `dispatch` calls `reduce` and returns the
//! effects. `make gen` writes the view model that copies `state()` and performs
//! the effects. The view model does not compute the next state. Shared HTTP and
//! realtime work can also live in a `pub mod <task>;` submodule as a `pub`
//! function or `pub async fn`.
//!
//! Screens, navigation chrome, and storage stay in the apps. `make gen` also
//! writes the repository interface: one read per `new` argument, one method per
//! effect. Implementations store the raw values an effect names. Strings,
//! tokens, and icons stay in contracts. Helpers stay private or `pub(crate)`.
//! `pub use` is not exported.
//!
//! Run `make gen` after changing Rust in `logic/src/`. It writes `glue.rs`,
//! `Logic.kt`, `Logic.swift`, the web binding, and each store's view model.
//! Do not edit those files.
//!
//! A public function can be sync or `async` and use `bool`, `i32`, `i64`,
//! `f64`, `String`, an `&str` argument, `Option`, `Vec`, a `pub` struct or
//! enum in `logic/src/`, and `Result` whose error is a `pub` enum in `logic/src/`.
//! Enum variants are unit or named fields. On web, build a data-carrying action
//! with its factory (`select_appearance`), because the bridge cannot construct one.
//!
//! A store is a `pub` struct with private fields. Export `new(...) -> Self`,
//! `state`, and `dispatch`. `make gen` lowers it to an object. Callbacks and
//! async methods stay on the app side.

/// The appearance choice. Stored ids are `system`, `light`, and `dark`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Appearance {
    System,
    Light,
    Dark,
}

/// What the Settings screen renders that is a product rule.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SettingsState {
    pub appearance: Appearance,
}

/// A user intent on the Settings screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettingsAction {
    SelectAppearance { appearance: Appearance },
}

/// Work the app must do after a Settings transition. Carries ids, not platform APIs.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SettingsEffect {
    PersistAppearance { id: String },
}

/// The next state and the effects to perform, in order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SettingsStep {
    pub state: SettingsState,
    pub effects: Vec<SettingsEffect>,
}

/// The current Settings snapshot. The generated view model owns one of these,
/// copies `state` after `dispatch`, and performs the effects. Fields stay
/// private so the bridge exports the object instead of a record.
pub struct SettingsStore {
    state: SettingsState,
}

impl SettingsStore {
    /// `stored` is the raw appearance id, the same value `settings_load` takes.
    pub fn new(stored: Option<String>) -> Self {
        Self { state: settings_load(stored) }
    }

    pub fn state(&self) -> SettingsState {
        self.state
    }

    /// Applies one action and returns the effects, in order. Does not run them.
    pub fn dispatch(&mut self, action: SettingsAction) -> Vec<SettingsEffect> {
        let step = settings_reduce(self.state, action);
        self.state = step.state;
        step.effects
    }
}

/// The state for a stored appearance id. Missing and unknown values are System.
pub fn settings_load(stored: Option<String>) -> SettingsState {
    SettingsState {
        appearance: appearance_from_id(stored.as_deref()),
    }
}

/// Applies one Settings action. Pure: the caller performs `effects`.
/// `state` is part of the reducer contract. This action replaces it outright.
#[allow(unused_variables)]
pub fn settings_reduce(state: SettingsState, action: SettingsAction) -> SettingsStep {
    match action {
        SettingsAction::SelectAppearance { appearance } => SettingsStep {
            state: SettingsState { appearance },
            effects: vec![SettingsEffect::PersistAppearance {
                id: appearance_id(appearance),
            }],
        },
    }
}

/// Builds [SettingsAction::SelectAppearance]. Web cannot construct a data-carrying enum, so every app uses this.
pub fn select_appearance(appearance: Appearance) -> SettingsAction {
    SettingsAction::SelectAppearance { appearance }
}

/// The choices Settings offers, in display order.
pub fn appearance_options() -> Vec<Appearance> {
    vec![Appearance::System, Appearance::Light, Appearance::Dark]
}

/// The stored id for an appearance.
pub fn appearance_id(appearance: Appearance) -> String {
    match appearance {
        Appearance::System => "system",
        Appearance::Light => "light",
        Appearance::Dark => "dark",
    }
    .to_string()
}

/// Whether to render dark, given the choice and the system setting.
pub fn appearance_is_dark(appearance: Appearance, system_is_dark: bool) -> bool {
    match appearance {
        Appearance::Dark => true,
        Appearance::Light => false,
        Appearance::System => system_is_dark,
    }
}

fn appearance_from_id(stored: Option<&str>) -> Appearance {
    match stored {
        Some("light") => Appearance::Light,
        Some("dark") => Appearance::Dark,
        _ => Appearance::System,
    }
}

#[cfg(not(target_arch = "wasm32"))]
uniffi::setup_scaffolding!();
pub mod sdk;
mod glue;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_and_unknown_stored_values_are_system() {
        assert_eq!(settings_load(None).appearance, Appearance::System);
        assert_eq!(settings_load(Some("sepia".into())).appearance, Appearance::System);
        assert_eq!(settings_load(Some(String::new())).appearance, Appearance::System);
    }

    #[test]
    fn known_stored_values_load() {
        assert_eq!(settings_load(Some("system".into())).appearance, Appearance::System);
        assert_eq!(settings_load(Some("light".into())).appearance, Appearance::Light);
        assert_eq!(settings_load(Some("dark".into())).appearance, Appearance::Dark);
    }

    #[test]
    fn store_loads_once_and_dispatch_matches_reduce() {
        let mut store = SettingsStore::new(None);
        assert_eq!(store.state(), settings_load(None));
        let action = select_appearance(Appearance::Dark);
        let step = settings_reduce(store.state(), action);
        assert_eq!(store.dispatch(action), step.effects);
        assert_eq!(store.state(), step.state);

        let restored = SettingsStore::new(Some("light".into()));
        assert_eq!(restored.state(), settings_load(Some("light".into())));
        assert_eq!(restored.state().appearance, Appearance::Light);
    }

    #[test]
    fn selecting_an_appearance_replaces_state_and_persists_its_id() {
        let step = settings_reduce(settings_load(None), select_appearance(Appearance::Dark));
        assert_eq!(step.state.appearance, Appearance::Dark);
        assert_eq!(
            step.effects,
            vec![SettingsEffect::PersistAppearance { id: "dark".into() }]
        );
        let again = settings_reduce(step.state, select_appearance(Appearance::Light));
        assert_eq!(again.state.appearance, Appearance::Light);
        assert_eq!(
            again.effects,
            vec![SettingsEffect::PersistAppearance { id: "light".into() }]
        );
    }

    #[test]
    fn dark_follows_the_choice_and_system_follows_the_device() {
        assert!(appearance_is_dark(Appearance::Dark, false));
        assert!(!appearance_is_dark(Appearance::Light, true));
        assert!(appearance_is_dark(Appearance::System, true));
        assert!(!appearance_is_dark(Appearance::System, false));
    }

    #[test]
    fn ids_round_trip_and_options_are_the_three_choices() {
        assert_eq!(appearance_options(), vec![Appearance::System, Appearance::Light, Appearance::Dark]);
        for appearance in appearance_options() {
            assert_eq!(settings_load(Some(appearance_id(appearance))).appearance, appearance);
        }
    }
}
