//! Test-only stores used to measure shared-logic binding cost.
//! This crate is not part of the template app and is not exported by `make gen`.

pub const CATALOG_SIZE: usize = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Appearance {
    System,
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SettingsState {
    pub appearance: Appearance,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettingsAction {
    SelectAppearance { appearance: Appearance },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SettingsEffect {
    PersistAppearance { id: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SettingsStep {
    pub state: SettingsState,
    pub effects: Vec<SettingsEffect>,
}

pub struct SettingsStore {
    state: SettingsState,
}

impl SettingsStore {
    pub fn new() -> Self {
        Self {
            state: SettingsState {
                appearance: Appearance::System,
            },
        }
    }

    pub fn state(&self) -> SettingsState {
        self.state
    }

    pub fn dispatch(&mut self, action: SettingsAction) -> Vec<SettingsEffect> {
        let step = settings_reduce(self.state, action);
        self.state = step.state;
        step.effects
    }
}

impl Default for SettingsStore {
    fn default() -> Self {
        Self::new()
    }
}

pub fn settings_reduce(_state: SettingsState, action: SettingsAction) -> SettingsStep {
    match action {
        SettingsAction::SelectAppearance { appearance } => SettingsStep {
            state: SettingsState { appearance },
            effects: vec![SettingsEffect::PersistAppearance {
                id: appearance_id(appearance).to_string(),
            }],
        },
    }
}

pub fn appearance_id(appearance: Appearance) -> &'static str {
    match appearance {
        Appearance::System => "system",
        Appearance::Light => "light",
        Appearance::Dark => "dark",
    }
}

/// Native Settings path: assign the choice in process, with no store copy.
pub fn native_select_appearance(appearance: Appearance) -> Appearance {
    appearance
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Product {
    pub id: String,
    pub name: String,
    pub price_cents: i32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CatalogState {
    pub selected_id: Option<String>,
    pub query: String,
    pub revision: i32,
    pub products: Vec<Product>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CatalogAction {
    Select { id: String },
    SetQuery { query: String },
    Tick,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CatalogEffect {
    PersistSelection { id: String },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CatalogStep {
    pub state: CatalogState,
    pub effects: Vec<CatalogEffect>,
}

pub struct CatalogStore {
    state: CatalogState,
}

impl CatalogStore {
    pub fn new() -> Self {
        Self {
            state: catalog_load(),
        }
    }

    pub fn state(&self) -> CatalogState {
        self.state.clone()
    }

    pub fn dispatch(&mut self, action: CatalogAction) -> Vec<CatalogEffect> {
        let step = catalog_reduce(self.state.clone(), action);
        self.state = step.state;
        step.effects
    }
}

impl Default for CatalogStore {
    fn default() -> Self {
        Self::new()
    }
}

pub fn catalog_load() -> CatalogState {
    CatalogState {
        selected_id: None,
        query: String::new(),
        revision: 0,
        products: (0..CATALOG_SIZE)
            .map(|index| Product {
                id: format!("p{index}"),
                name: format!("Product {index}"),
                price_cents: 100 + index as i32,
            })
            .collect(),
    }
}

pub fn catalog_reduce(mut state: CatalogState, action: CatalogAction) -> CatalogStep {
    let mut effects = Vec::new();
    match action {
        CatalogAction::Select { id } => {
            state.selected_id = Some(id.clone());
            effects.push(CatalogEffect::PersistSelection { id });
        }
        CatalogAction::SetQuery { query } => {
            state.query = query;
        }
        CatalogAction::Tick => {
            state.revision = state.revision.saturating_add(1);
        }
    }
    CatalogStep { state, effects }
}

/// Native large-state path: mutate one field and keep the product list in place.
pub fn native_catalog_tick(state: &mut CatalogState) {
    state.revision = state.revision.saturating_add(1);
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::*;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub struct WasmSettingsStore {
        inner: SettingsStore,
    }

    #[wasm_bindgen]
    impl WasmSettingsStore {
        #[wasm_bindgen(constructor)]
        pub fn new() -> WasmSettingsStore {
            Self {
                inner: SettingsStore::new(),
            }
        }

        pub fn dispatch_dark(&mut self) -> u32 {
            self.inner
                .dispatch(SettingsAction::SelectAppearance {
                    appearance: Appearance::Dark,
                })
                .len() as u32
        }

        pub fn appearance(&self) -> u32 {
            match self.inner.state().appearance {
                Appearance::System => 0,
                Appearance::Light => 1,
                Appearance::Dark => 2,
            }
        }
    }

    #[wasm_bindgen]
    pub struct WasmCatalogStore {
        inner: CatalogStore,
    }

    #[wasm_bindgen]
    impl WasmCatalogStore {
        #[wasm_bindgen(constructor)]
        pub fn new() -> WasmCatalogStore {
            Self {
                inner: CatalogStore::new(),
            }
        }

        pub fn tick(&mut self) -> i32 {
            self.inner.dispatch(CatalogAction::Tick);
            self.inner.state().revision
        }

        pub fn set_query(&mut self, query: String) -> usize {
            self.inner.dispatch(CatalogAction::SetQuery { query });
            self.inner.state().products.len()
        }

        pub fn select_first(&mut self) -> usize {
            self.inner.dispatch(CatalogAction::Select {
                id: "p0".into(),
            });
            self.inner.state().products.len()
        }

        pub fn product_count(&self) -> usize {
            self.inner.state().products.len()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_holds_one_thousand_products() {
        let store = CatalogStore::new();
        assert_eq!(store.state().products.len(), CATALOG_SIZE);
    }

    #[test]
    fn settings_dispatch_matches_reduce() {
        let mut store = SettingsStore::new();
        let action = SettingsAction::SelectAppearance {
            appearance: Appearance::Dark,
        };
        let step = settings_reduce(store.state(), action);
        assert_eq!(store.dispatch(action), step.effects);
        assert_eq!(store.state(), step.state);
    }
}
