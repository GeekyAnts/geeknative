use crate::model::Appearance;
use crate::repository::SettingsRepository;
use crate::view_models::settings::{settings_load, SettingsState};

/// Whether to render dark, given the choice and the system setting.
pub fn appearance_is_dark(appearance: Appearance, system_is_dark: bool) -> bool {
    match appearance {
        Appearance::Dark => true,
        Appearance::Light => false,
        Appearance::System => system_is_dark,
    }
}

#[allow(dead_code)] // Used by the crate test. The apps call `settings_load` with the id they stored.
pub(crate) fn load_from(repo: &impl SettingsRepository) -> SettingsState {
    settings_load(repo.load_appearance())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Appearance;
    use crate::repository::MemorySettingsRepository;

    #[test]
    fn load_from_reads_the_stored_id() {
        let repo = MemorySettingsRepository::default();
        assert_eq!(load_from(&repo).appearance, Appearance::System);
        repo.persist_appearance("dark");
        assert_eq!(load_from(&repo).appearance, Appearance::Dark);
    }
}
