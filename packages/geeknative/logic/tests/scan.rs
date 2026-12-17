use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

use geeknative_logic::{scan_crate, scan_file, write_glue, SdkStamp};

const SAMPLE: &str = r#"
pub struct Greeting { pub name: String, pub enthusiastic: bool }
pub enum Tone { Plain, Loud }
pub enum Detail { None, Note { text: String } }
pub enum LogicError { Empty, Http { status: i32, body: String } }
pub fn format_greeting(name: &str) -> String { name.into() }
pub fn greet(greeting: Greeting) -> String { greeting.name }
pub fn labels(names: Vec<String>) -> Vec<String> { names }
pub fn optional_name(name: Option<String>) -> String { name.unwrap_or_default() }
pub fn tone_label(tone: Tone) -> String { String::new() }
pub fn detail_text(detail: Detail) -> String { String::new() }
pub fn require_name(name: &str) -> Result<String, LogicError> { Ok(name.into()) }
pub async fn fetch_greeting(name: &str) -> Result<Greeting, LogicError> {
    Ok(Greeting { name: name.into(), enthusiastic: true })
}
fn helper() {}
pub(crate) fn hidden() {}
"#;

#[test]
fn scans_the_public_root_api_including_async() {
    let abi = scan_file(SAMPLE).unwrap();
    assert_eq!(abi.functions.len(), 8);
    assert!(abi
        .functions
        .iter()
        .all(|func| func.name != "helper" && func.name != "hidden"));
    let async_fn = abi
        .functions
        .iter()
        .find(|func| func.name == "fetch_greeting")
        .unwrap();
    assert!(async_fn.is_async);
    let sync_fn = abi
        .functions
        .iter()
        .find(|func| func.name == "format_greeting")
        .unwrap();
    assert!(!sync_fn.is_async);
    assert!(
        abi.enums
            .iter()
            .find(|enm| enm.name == "LogicError")
            .unwrap()
            .error
    );
    assert!(
        !abi.enums
            .iter()
            .find(|enm| enm.name == "Tone")
            .unwrap()
            .error
    );
}

#[test]
fn scans_multi_file_public_submodules_and_emits_paths() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("geeknative-scan-test-{stamp}"));
    let app = root.join("crates").join("app");
    let src = app.join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(
        app.join("Cargo.toml"),
        "[package]\nname = \"logic\"\nversion = \"0.1.0\"\n\n[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]\nuniffi = \"=0.33.0\"\n\n[target.'cfg(target_arch = \"wasm32\")'.dependencies]\nwasm-bindgen = \"=0.2.130\"\n",
    )
    .unwrap();
    fs::write(
        src.join("lib.rs"),
        "pub mod common;\npub mod posts;\nmod internal;\n",
    )
    .unwrap();
    fs::write(
        src.join("common.rs"),
        "pub enum ApiError { NotFound, Http { status: i32, reason: String } }\n",
    )
    .unwrap();
    fs::write(
        src.join("posts.rs"),
        "use crate::common::ApiError;\npub struct Post { pub id: String, pub title: String }\npub async fn list_posts() -> Result<Vec<Post>, ApiError> { Ok(vec![]) }\n",
    )
    .unwrap();
    fs::write(src.join("internal.rs"), "pub fn secret_helper() -> i32 { 42 }\n").unwrap();

    let abi = scan_crate(&src).unwrap();
    assert_eq!(abi.structs.len(), 1);
    assert_eq!(abi.structs[0].name, "Post");
    assert_eq!(abi.structs[0].module_path, vec!["posts"]);
    assert_eq!(abi.enums.len(), 1);
    assert_eq!(abi.enums[0].name, "ApiError");
    assert!(abi.enums[0].error);
    assert_eq!(abi.functions.len(), 1);
    assert_eq!(abi.functions[0].name, "list_posts");
    assert!(abi.functions[0].is_async);

    let sdk = SdkStamp {
        version: "0.1.0",
        uniffi: "=0.33.0",
        wasm_bindgen: "=0.2.130",
        wasm_bindgen_futures: "=0.4.80",
        js_sys: "=0.3.107",
        serde: "1",
        serde_json: "1",
        async_trait: "0.1",
        sdks: &[],
        sdk_core: None,
        sdk_core_path: None,
        crates: &[],
        crate_paths: &[],
    };
    write_glue(&app, &abi, &sdk).unwrap();
    let glue = fs::read_to_string(root.join("bindings/ffi/src/glue.rs")).unwrap();
    assert!(glue.contains("pub async fn list_posts()"));
    assert!(glue.contains("app::posts::list_posts().await"));
    assert!(glue.contains("app::posts::Post"));
    assert!(glue.contains("app::common::ApiError"));
    assert!(glue.contains("pub trait PlatformHttp"));
    assert!(glue.contains("pub trait PlatformStorage"));
    assert!(glue.contains("pub fn configure_logic_sdk"));
    assert!(glue.contains("app::sdk::install_panic_hook()"));
    assert!(glue.contains("app::sdk::note_boundary"));
    let wasm = fs::read_to_string(root.join("bindings/wasm/src/glue.rs")).unwrap();
    assert!(wasm.contains("into_js_error"));
    assert!(wasm.contains("app::posts::list_posts().await"));
    assert!(wasm.contains("app::sdk::note_boundary"));
    assert!(wasm.contains("hostLogicReport"));

    let sdk_rs = fs::read_to_string(root.join("crates/services/src/lib.rs")).unwrap();
    assert!(sdk_rs.contains("pub mod http;"));
    assert!(sdk_rs.contains("pub mod storage;"));
    assert!(sdk_rs.contains("pub mod testing;"));
    assert!(!sdk_rs.contains("pub mod http {"));
    assert!(fs::read_to_string(root.join("crates/services/src/http/mod.rs")).unwrap().contains("pub fn get"));
    assert!(fs::read_to_string(root.join("crates/services/src/storage/mod.rs"))
        .unwrap()
        .contains("pub fn get(key: &str)"));
    let platform = fs::read_to_string(root.join("crates/platform/src/lib.rs")).unwrap();
    assert!(platform.contains("trait HostHttp"));
    assert!(platform.contains("mod secure_store;"));
    assert!(fs::read_to_string(root.join("crates/platform/src/secure_store.rs")).unwrap().contains("trait SecureStore"));
    let lib_rs = fs::read_to_string(src.join("lib.rs")).unwrap();
    assert!(lib_rs.contains("pub use services::*;"));

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn allows_returning_built_in_sdk_error_without_custom_enum() {
    let abi = scan_file(
        "use crate::sdk::SdkError;\npub async fn load_profile(id: &str) -> Result<String, SdkError> { Ok(id.into()) }\n",
    )
    .unwrap();
    assert_eq!(abi.functions.len(), 1);
    assert_eq!(abi.functions[0].name, "load_profile");
    assert!(abi.functions[0].is_async);
}

#[test]
fn allows_a_unit_success_type() {
    let abi = scan_file(
        "use crate::sdk::SdkError;\npub async fn delete_item(id: String) -> Result<(), SdkError> { Ok(()) }\n",
    )
    .unwrap();
    assert_eq!(abi.functions[0].name, "delete_item");
    let ret = format!("{:?}", abi.functions[0].ret);
    assert!(ret.contains("Unit"), "{ret}");
}

#[test]
fn rejects_unsupported_signatures_and_duplicates() {
    let error =
        scan_file("use std::collections::HashMap; pub fn sizes(map: HashMap<String, i32>) {}")
            .unwrap_err();
    assert!(
        error.to_string().contains("sizes") && error.to_string().contains("HashMap"),
        "{error}"
    );

    let dup = scan_file("pub mod a { pub fn ping() {} } pub mod b { pub fn ping() {} }")
        .unwrap_err();
    assert!(dup.to_string().contains("duplicate exported function `ping`"), "{dup}");
}
#[test]
fn scans_zero_argument_store_constructor() {
    let abi = scan_file(
        "pub struct CounterStore { count: i32 }\nimpl CounterStore {\n    pub fn new() -> Self { Self { count: 0 } }\n    pub fn state(&self) -> i32 { self.count }\n}\n",
    )
    .unwrap();
    assert_eq!(abi.objects.len(), 1);
    assert_eq!(abi.objects[0].methods.len(), 2);
    assert_eq!(abi.objects[0].methods[0].name, "new");
    assert!(abi.objects[0].methods[0].args.is_empty());
}

#[test]
fn scans_a_reexported_module_at_the_crate_root() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("geeknative-scan-reexport-{stamp}"));
    let src = root.join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(src.join("lib.rs"), "mod counter;\npub use counter::*;\nmod hidden;\n").unwrap();
    fs::write(
        src.join("counter.rs"),
        r#"
        pub struct Counter { value: i32 }
        pub fn counter_label() -> String { String::new() }
        impl Counter {
            pub fn new(value: i32) -> Self { Self { value } }
            pub fn state(&self) -> i32 { self.value }
            pub fn dispatch(&mut self, value: i32) { self.value = value; }
        }
        fn helper() {}
        pub(crate) fn hidden() {}
        "#,
    )
    .unwrap();
    fs::write(src.join("hidden.rs"), "pub fn secret() -> i32 { 1 }\n").unwrap();

    let abi = scan_crate(&src).unwrap();
    let counter = abi.objects.iter().find(|item| item.name == "Counter").unwrap();
    assert_eq!(counter.methods.len(), 3);
    let label = abi
        .functions
        .iter()
        .find(|func| func.name == "counter_label")
        .unwrap();
    assert!(label.module_path.is_empty());
    assert!(abi
        .functions
        .iter()
        .all(|func| func.name != "secret" && func.name != "helper"));

    let _ = fs::remove_dir_all(&root);
}

#[test]
fn rejects_an_unresolved_reexport() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("geeknative-scan-missing-{stamp}"));
    let src = root.join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(src.join("lib.rs"), "pub use missing::*;\n").unwrap();
    let error = scan_crate(&src).unwrap_err();
    assert!(error.to_string().contains("missing"), "{error}");
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn scans_a_path_dependency_reexported_from_the_app_crate() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("geeknative-scan-dep-{stamp}"));
    let app = root.join("crates").join("app");
    let feature = root.join("crates").join("modules").join("notes");
    fs::create_dir_all(app.join("src")).unwrap();
    fs::create_dir_all(feature.join("src")).unwrap();
    fs::write(
        app.join("Cargo.toml"),
        "[package]\nname = \"logic\"\nversion = \"0.1.0\"\n\n[dependencies]\nnotes = { path = \"../modules/notes\" }\n",
    )
    .unwrap();
    fs::write(app.join("src").join("lib.rs"), "pub use notes::*;\n").unwrap();
    fs::write(
        feature.join("src").join("lib.rs"),
        "pub struct Note { id: String }\npub fn note_label() -> String { String::new() }\nimpl Note {\n    pub fn new(id: String) -> Self { Self { id } }\n    pub fn state(&self) -> String { self.id.clone() }\n}\n",
    )
    .unwrap();
    let abi = scan_crate(&app.join("src")).unwrap();
    assert!(abi.objects.iter().any(|item| item.name == "Note"));
    assert!(abi.functions.iter().any(|func| func.name == "note_label" && func.module_path.is_empty()));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn follows_pub_use_into_a_feature_module() {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    let root = std::env::temp_dir().join(format!("geeknative-scan-reexport-{stamp}"));
    let app = root.join("crates").join("app");
    let feature = root.join("crates").join("modules").join("settings");
    fs::create_dir_all(app.join("src")).unwrap();
    fs::create_dir_all(feature.join("src").join("view_models")).unwrap();
    fs::write(
        app.join("Cargo.toml"),
        "[package]\nname = \"app\"\nversion = \"0.1.0\"\n\n[dependencies]\nsettings = { path = \"../modules/settings\" }\n",
    )
    .unwrap();
    fs::write(app.join("src").join("lib.rs"), "pub use settings::*;\n").unwrap();
    fs::write(
        feature.join("Cargo.toml"),
        "[package]\nname = \"settings\"\nversion = \"0.1.0\"\n",
    )
    .unwrap();
    fs::write(
        feature.join("src").join("lib.rs"),
        "mod view_models;\npub use view_models::screen::{ScreenStore, screen_load};\n",
    )
    .unwrap();
    fs::write(feature.join("src").join("view_models").join("mod.rs"), "pub mod screen;\n").unwrap();
    fs::write(
        feature.join("src").join("view_models").join("screen.rs"),
        "pub struct ScreenStore { value: String }\nimpl ScreenStore {\n    pub fn new(value: Option<String>) -> Self { Self { value: value.unwrap_or_default() } }\n    pub fn state(&self) -> String { self.value.clone() }\n    pub fn dispatch(&mut self, action: String) -> Vec<String> { let _ = action; Vec::new() }\n}\npub fn screen_load(value: Option<String>) -> String { value.unwrap_or_default() }\n",
    )
    .unwrap();
    let abi = scan_crate(&app.join("src")).unwrap();
    let store = abi.objects.iter().find(|item| item.name == "ScreenStore").unwrap();
    assert!(store.methods.iter().any(|method| method.name == "state"));
    assert!(abi.functions.iter().any(|func| func.name == "screen_load"));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn scans_an_api_module_reexported_from_services() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("geeknative-scan-api-{stamp}"));
    let app = root.join("crates").join("app");
    let services = root.join("crates").join("services");
    fs::create_dir_all(app.join("src")).unwrap();
    fs::create_dir_all(services.join("src").join("api")).unwrap();
    fs::write(
        app.join("Cargo.toml"),
        "[package]\nname = \"app\"\nversion = \"0.1.0\"\n\n[dependencies]\nservices = { path = \"../services\" }\n",
    )
    .unwrap();
    fs::write(app.join("src").join("lib.rs"), "pub use services::api;\n").unwrap();
    fs::write(
        services.join("src").join("lib.rs"),
        "pub mod http { }\npub mod api;\n",
    )
    .unwrap();
    fs::write(
        services.join("src").join("api").join("mod.rs"),
        "pub mod stories;\n",
    )
    .unwrap();
    fs::write(
        services.join("src").join("api").join("stories.rs"),
        "pub async fn get_story(id: String) -> String { id }\n",
    )
    .unwrap();
    let abi = scan_crate(&app.join("src")).unwrap();
    let story = abi.functions.iter().find(|func| func.name == "get_story").unwrap();
    assert_eq!(story.module_path, vec!["api".to_string(), "stories".to_string()]);
    let _ = fs::remove_dir_all(&root);
}
