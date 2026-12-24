use crate::model::{appearance_id, Appearance};
use crate::utils::appearance_from_id;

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
/// applies `dispatch`'s step, and performs the effects. Fields stay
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

    /// Applies one action and returns the next snapshot plus the effects, in order.
    /// Does not run the effects.
    pub fn dispatch(&mut self, action: SettingsAction) -> SettingsStep {
        let step = settings_reduce(self.state, action);
        self.state = step.state;
        step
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
