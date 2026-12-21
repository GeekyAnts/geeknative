//! Auth token, current user, and sign-out.
//! The token is the bearer token `http` attaches. Signing out clears it and publishes [`crate::events::AppEvent::LoggedOut`].

use std::sync::Mutex;

static USER_ID: Mutex<Option<String>> = Mutex::new(None);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Session {
    pub token: Option<String>,
    pub user_id: Option<String>,
}

pub fn current() -> Session {
    Session {
        token: crate::config::auth_token(),
        user_id: USER_ID.lock().expect("session").clone(),
    }
}

pub fn sign_in(token: impl Into<String>, user_id: impl Into<String>) {
    crate::config::set_auth_token(Some(token.into()));
    *USER_ID.lock().expect("session") = Some(user_id.into());
}

/// Replaces the bearer token and keeps the current user.
pub fn refresh_token(token: impl Into<String>) {
    crate::config::set_auth_token(Some(token.into()));
}

pub fn sign_out() {
    crate::config::set_auth_token(None);
    *USER_ID.lock().expect("session") = None;
    crate::events::publish(crate::events::AppEvent::LoggedOut);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_in_refresh_and_sign_out() {
        let _guard = crate::events::TEST_LOCK.lock().expect("session tests");
        let _ = crate::events::take();
        sign_in("token-a", "user-1");
        assert_eq!(
            current(),
            Session { token: Some("token-a".into()), user_id: Some("user-1".into()) }
        );
        refresh_token("token-b");
        assert_eq!(current().token.as_deref(), Some("token-b"));
        assert_eq!(current().user_id.as_deref(), Some("user-1"));
        sign_out();
        assert_eq!(current(), Session { token: None, user_id: None });
        assert_eq!(crate::events::take(), vec![crate::events::AppEvent::LoggedOut]);
    }
}
