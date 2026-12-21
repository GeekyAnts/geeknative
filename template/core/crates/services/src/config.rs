
use super::{state, SdkConfig};

pub fn current() -> SdkConfig {
    state().read().unwrap().config.clone()
}

pub fn environment() -> String {
    state().read().unwrap().config.environment.clone()
}

pub fn api_base_url() -> Option<String> {
    state().read().unwrap().config.api_base_url.clone()
}

pub fn ws_url() -> Option<String> {
    state().read().unwrap().config.ws_url.clone()
}

pub fn realtime_enabled() -> bool {
    state().read().unwrap().config.realtime_enabled
}

/// Sets or clears the bearer token automatically attached to `sdk::http` requests (unless a request sets its own `Authorization` header).
pub fn set_auth_token(token: Option<String>) {
    state().write().unwrap().auth_token = token.filter(|t| !t.is_empty());
}

pub fn auth_token() -> Option<String> {
    state().read().unwrap().auth_token.clone()
}
