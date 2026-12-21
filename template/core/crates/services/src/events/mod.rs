//! App-wide events. Subscribers pull them; this module does not start a thread.

use std::sync::Mutex;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AppEvent {
    LoggedOut,
    NetworkChanged { online: bool },
}

static BUS: Mutex<Vec<AppEvent>> = Mutex::new(Vec::new());

#[cfg(test)]
pub(crate) static TEST_LOCK: Mutex<()> = Mutex::new(());

pub fn publish(event: AppEvent) {
    BUS.lock().expect("event bus").push(event);
}

/// Events published since the last call, in order.
pub fn take() -> Vec<AppEvent> {
    std::mem::take(&mut *BUS.lock().expect("event bus"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn take_drains_the_bus() {
        let _guard = super::TEST_LOCK.lock().expect("event tests");
        let _ = take();
        publish(AppEvent::NetworkChanged { online: false });
        publish(AppEvent::LoggedOut);
        assert_eq!(
            take(),
            vec![AppEvent::NetworkChanged { online: false }, AppEvent::LoggedOut]
        );
        assert!(take().is_empty());
    }
}
