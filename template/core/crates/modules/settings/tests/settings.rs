use settings::{
    appearance_id, appearance_is_dark, appearance_options, select_appearance, settings_load, settings_reduce, Appearance,
    SettingsEffect, SettingsStore,
};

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
    let dispatched = store.dispatch(action);
    assert_eq!(dispatched, step);
    assert_eq!(store.state(), dispatched.state);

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
    assert_eq!(
        appearance_options(),
        vec![Appearance::System, Appearance::Light, Appearance::Dark]
    );
    for appearance in appearance_options() {
        assert_eq!(settings_load(Some(appearance_id(appearance))).appearance, appearance);
    }
}
