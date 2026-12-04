use geeknative_logic::scan_file;

const SAMPLE: &str = r#"
pub struct Greeting { pub name: String, pub enthusiastic: bool }
pub enum Tone { Plain, Loud }
pub enum Detail { None, Note { text: String } }
pub enum LogicError { Empty }
pub fn format_greeting(name: &str) -> String { name.into() }
pub fn greet(greeting: Greeting) -> String { greeting.name }
pub fn labels(names: Vec<String>) -> Vec<String> { names }
pub fn optional_name(name: Option<String>) -> String { name.unwrap_or_default() }
pub fn tone_label(tone: Tone) -> String { String::new() }
pub fn detail_text(detail: Detail) -> String { String::new() }
pub fn require_name(name: &str) -> Result<String, LogicError> { Ok(name.into()) }
fn helper() {}
pub(crate) fn hidden() {}
"#;

#[test]
fn scans_the_public_root_api() {
    let abi = scan_file(SAMPLE).unwrap();
    assert_eq!(abi.functions.len(), 7);
    assert!(abi.functions.iter().all(|func| func.name != "helper" && func.name != "hidden"));
    assert!(abi.enums.iter().find(|enm| enm.name == "LogicError").unwrap().error);
    assert!(!abi.enums.iter().find(|enm| enm.name == "Tone").unwrap().error);
}

#[test]
fn rejects_unsupported_signatures() {
    let error = scan_file("use std::collections::HashMap; pub fn sizes(map: HashMap<String, i32>) {}").unwrap_err();
    assert!(error.to_string().contains("sizes") && error.to_string().contains("HashMap"), "{error}");
    let error = scan_file("pub async fn later() {}").unwrap_err();
    assert!(error.to_string().contains("async"), "{error}");
    let error = scan_file("pub struct Note { pub id: String } impl Note { pub fn blank() -> Note { Note { id: String::new() } } }").unwrap_err();
    assert!(error.to_string().contains("methods are not exported on a record"), "{error}");
}

#[test]
fn scans_a_store() {
    let abi = scan_file(
        r#"
        pub struct Counter { value: i32 }
        impl Counter {
            pub fn new(value: i32) -> Self { Self { value } }
            pub fn state(&self) -> i32 { self.value }
            pub fn dispatch(&mut self, value: i32) { self.value = value; }
            fn hidden(&self) {}
        }
        "#,
    )
    .unwrap();
    assert!(abi.structs.iter().all(|item| item.name != "Counter"));
    let counter = abi.objects.iter().find(|item| item.name == "Counter").unwrap();
    assert_eq!(counter.methods.len(), 3);
    assert!(counter.methods.iter().any(|method| method.name == "new" && method.ret.is_none()));
    assert!(counter.methods.iter().any(|method| method.name == "dispatch"));
}
