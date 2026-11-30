use logic::{format_greeting, require_name, LogicError};

#[test]
fn greets_by_name() {
    assert_eq!(format_greeting("Ada"), "Hello, Ada");
}

#[test]
fn rejects_an_empty_name() {
    assert!(matches!(require_name(""), Err(LogicError::Empty)));
    assert_eq!(require_name("Ada").unwrap(), "Hello, Ada");
}
