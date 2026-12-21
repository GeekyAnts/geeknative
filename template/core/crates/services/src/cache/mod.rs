//! In-memory values for the current process. This is not the host key-value store.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

fn cache() -> &'static Mutex<HashMap<String, String>> {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn insert(key: impl Into<String>, value: impl Into<String>) {
    cache().lock().expect("cache").insert(key.into(), value.into());
}

pub fn get(key: &str) -> Option<String> {
    cache().lock().expect("cache").get(key).cloned()
}

pub fn invalidate(key: &str) {
    cache().lock().expect("cache").remove(key);
}

pub fn clear() {
    cache().lock().expect("cache").clear();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insert_get_and_invalidate() {
        clear();
        insert("story.1", "body");
        assert_eq!(get("story.1").as_deref(), Some("body"));
        invalidate("story.1");
        assert_eq!(get("story.1"), None);
    }
}
