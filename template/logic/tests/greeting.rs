use logic::format_greeting;

#[test]
fn greets_by_name() {
    assert_eq!(format_greeting("Ada"), "Hello, Ada");
}

/// Kotlin/Swift and JavaScript must see the same function names.
#[test]
fn facades_export_the_same_names() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let ffi = std::fs::read_to_string(root.join("ffi.rs")).unwrap();
    let wasm = std::fs::read_to_string(root.join("wasm.rs")).unwrap();
    assert_eq!(
        exported_names(&ffi, "uniffi::export"),
        exported_names(&wasm, "wasm_bindgen"),
        "ffi.rs and wasm.rs must export the same names"
    );
}

fn exported_names(source: &str, marker: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut after_marker = false;
    for line in source.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with(&format!("#[{marker}")) {
            after_marker = true;
            continue;
        }
        if after_marker {
            let rest = trimmed
                .strip_prefix("pub fn ")
                .or_else(|| trimmed.strip_prefix("fn "));
            if let Some(rest) = rest {
                let name = rest.split(['(', '<']).next().unwrap_or("").trim();
                if !name.is_empty() {
                    names.push(name.to_string());
                }
                after_marker = false;
            }
        }
    }
    names.sort();
    names
}
