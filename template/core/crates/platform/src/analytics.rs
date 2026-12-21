//! Product events the host forwards. `properties_json` is a JSON object.
pub trait Analytics: Send + Sync {
    fn track(&self, name: String, properties_json: String);
}
