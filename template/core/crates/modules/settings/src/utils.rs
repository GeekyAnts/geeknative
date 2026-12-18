use crate::model::Appearance;

pub(crate) fn appearance_from_id(stored: Option<&str>) -> Appearance {
    match stored {
        Some("light") => Appearance::Light,
        Some("dark") => Appearance::Dark,
        _ => Appearance::System,
    }
}
