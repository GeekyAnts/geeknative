/// The appearance choice. Stored ids are `system`, `light`, and `dark`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Appearance {
    System,
    Light,
    Dark,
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
