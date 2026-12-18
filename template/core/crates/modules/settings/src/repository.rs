//! The appearance id this feature stores. Apps keep the live repository
//! (UserDefaults, DataStore, localStorage). This trait is the in-crate port.
#![allow(dead_code)]

pub(crate) trait SettingsRepository {
    fn load_appearance(&self) -> Option<String>;
    fn persist_appearance(&self, id: &str);
}

#[derive(Default)]
pub(crate) struct MemorySettingsRepository {
    appearance: std::cell::RefCell<Option<String>>,
}

impl SettingsRepository for MemorySettingsRepository {
    fn load_appearance(&self) -> Option<String> {
        self.appearance.borrow().clone()
    }

    fn persist_appearance(&self, id: &str) {
        *self.appearance.borrow_mut() = Some(id.to_string());
    }
}
