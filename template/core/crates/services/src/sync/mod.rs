//! Offline queue. The app drains it; this module does not run work in the background.

use std::sync::Mutex;

use shared::{AppError, Result};

static QUEUE: Mutex<Vec<PendingOp>> = Mutex::new(Vec::new());

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PendingOp {
    pub id: String,
    pub kind: String,
    pub payload: String,
}

pub fn enqueue(id: impl Into<String>, kind: impl Into<String>, payload: impl Into<String>) -> Result<()> {
    let id = id.into();
    if id.is_empty() || id.chars().any(char::is_whitespace) {
        return Err(AppError::invalid("sync id is empty"));
    }
    let mut queue = QUEUE.lock().expect("sync queue");
    if queue.iter().any(|op| op.id == id) {
        return Err(AppError::invalid("sync id is already queued"));
    }
    queue.push(PendingOp { id, kind: kind.into(), payload: payload.into() });
    Ok(())
}

pub fn pending() -> Vec<PendingOp> {
    QUEUE.lock().expect("sync queue").clone()
}

/// Removes a queued operation. Returns whether it was present.
pub fn ack(id: &str) -> bool {
    let mut queue = QUEUE.lock().expect("sync queue");
    let before = queue.len();
    queue.retain(|op| op.id != id);
    queue.len() != before
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enqueue_rejects_a_blank_or_duplicate_id_and_ack_removes_one() {
        let _ = pending().into_iter().for_each(|op| {
            ack(&op.id);
        });
        assert!(enqueue(" ", "save", "{}").is_err());
        enqueue("op-1", "save", "{\"a\":1}").unwrap();
        assert!(enqueue("op-1", "save", "{}").is_err());
        assert_eq!(pending().len(), 1);
        assert!(ack("op-1"));
        assert!(!ack("op-1"));
        assert!(pending().is_empty());
    }
}
