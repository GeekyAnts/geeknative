//! Settings. The app crate re-exports this crate so `make gen` can see it.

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
