use std::fs;
use std::path::Path;

use crate::abi::{Abi, Enum, Function, Method, MethodKind, Object, Struct, Type};
use crate::runtime::{native_sdk_bridge, platform_rs, platform_trait_files, sdk_rs, web_sdk_bridge};

/// Version and dependency pins `make gen` stamps onto an app's logic crate.
pub struct SdkStamp<'a> {
    pub version: &'a str,
    pub uniffi: &'a str,
    pub wasm_bindgen: &'a str,
    pub wasm_bindgen_futures: &'a str,
    pub js_sys: &'a str,
    pub serde: &'a str,
    pub serde_json: &'a str,
    pub async_trait: &'a str,
    pub sdks: &'a [String],
    /// crates.io version of `geeknative-sdk-core` when a capability package is installed.
    /// `None` keeps the plugin module inlined in `sdk.rs`.
    pub sdk_core: Option<&'a str>,
    /// Path of `geeknative-sdk-core` relative to the app's `logic/` directory.
    /// `None` stamps the crates.io version.
    pub sdk_core_path: Option<&'a str>,
    /// `(crate name, version)` pairs stamped as dependencies.
    pub crates: &'a [(&'a str, &'a str)],
    /// `(crate name, path)` pairs. A path is relative to the app's `logic/` directory.
    pub crate_paths: &'a [(&'a str, &'a str)],
}

/// Writes platform, services, and the UniFFI and wasm binding crates.
/// `logic_dir` is `core/crates/app`. The cdylib stays named `logic`.
pub fn write_glue(logic_dir: &Path, abi: &Abi, sdk: &SdkStamp<'_>) -> anyhow::Result<()> {
    let workspace = logic_dir
        .parent()
        .and_then(|crates| crates.parent())
        .ok_or_else(|| anyhow::anyhow!("logic crate must live at core/crates/app"))?;
    let platform_dir = workspace.join("crates").join("platform");
    let services_dir = workspace.join("crates").join("services");
    let ffi_dir = workspace.join("bindings").join("ffi");
    let wasm_dir = workspace.join("bindings").join("wasm");
    fs::create_dir_all(platform_dir.join("src"))?;
    fs::create_dir_all(services_dir.join("src"))?;
    fs::create_dir_all(ffi_dir.join("src"))?;
    fs::create_dir_all(wasm_dir.join("src"))?;
    let platform_src = platform_dir.join("src");
    for (name, content) in platform_trait_files() {
        fs::write(platform_src.join(name), content)?;
    }
    fs::write(platform_src.join("lib.rs"), platform_rs(sdk.version))?;
    let services_src = services_dir.join("src");
    let mut services_source = sdk_rs(sdk.version, sdk.sdk_core.is_some());
    // Directory modules match the core layout. The others stay single files the emitter owns.
    for (name, as_directory) in [
        ("plugin", false),
        ("config", false),
        ("http", true),
        ("storage", true),
        ("testing", false),
        ("ws", false),
    ] {
        if let Some((next, body)) = take_inline_module(&services_source, name) {
            services_source = next;
            write_generated_module(&services_src, name, as_directory, &body)?;
        }
    }
    append_hand_modules(&services_src, &mut services_source);
    fs::write(services_src.join("lib.rs"), services_source)?;
    let _ = fs::remove_file(logic_dir.join("src").join("sdk.rs"));
    let _ = fs::remove_file(logic_dir.join("src").join("glue.rs"));
    let _ = fs::remove_file(logic_dir.join("uniffi.toml"));
    fs::write(ffi_dir.join("src").join("glue.rs"), ffi_glue(abi, sdk.version))?;
    fs::write(ffi_dir.join("src").join("lib.rs"), "uniffi::setup_scaffolding!();\nmod glue;\n")?;
    fs::write(ffi_dir.join("uniffi.toml"), uniffi_toml())?;
    fs::write(wasm_dir.join("src").join("glue.rs"), wasm_glue(abi, sdk.version))?;
    fs::write(
        wasm_dir.join("src").join("lib.rs"),
        "#[cfg(target_arch = \"wasm32\")]\nmod glue;\n",
    )?;
    stamp_cargo(logic_dir, sdk)?;
    ensure_runtime_manifests(&platform_dir, &services_dir, sdk)?;
    stamp_binding_manifests(&ffi_dir, &wasm_dir, sdk)?;
    ensure_workspace_members(workspace)?;
    ensure_bridge(
        &fs::read_to_string(logic_dir.join("src").join("lib.rs"))?,
        logic_dir,
    )?;
    Ok(())
}

/// Modules an app owns. `make gen` rewrites `lib.rs`, then declares whichever of these exist.
const HAND_MODULES: &[&str] = &["api", "session", "sync", "cache", "events"];

fn write_generated_module(src: &Path, name: &str, as_directory: bool, body: &str) -> anyhow::Result<()> {
    let body = format!("{}\n", dedent_module_body(body).trim_end());
    if as_directory {
        let dir = src.join(name);
        fs::create_dir_all(&dir)?;
        fs::write(dir.join("mod.rs"), body)?;
        let _ = fs::remove_file(src.join(format!("{name}.rs")));
    } else {
        fs::write(src.join(format!("{name}.rs")), body)?;
    }
    Ok(())
}

fn dedent_module_body(body: &str) -> String {
    let lines: Vec<&str> = body.lines().collect();
    let uniform = lines.iter().all(|line| line.is_empty() || line.starts_with("    "));
    if !uniform {
        return if body.ends_with('\n') { body.to_string() } else { format!("{body}\n") };
    }
    let mut out = String::new();
    for line in lines {
        out.push_str(line.strip_prefix("    ").unwrap_or(line));
        out.push('\n');
    }
    out
}

/// Pulls `pub mod name { ... }` out of the generated runtime so the folder layout survives `make gen`.
fn take_inline_module(source: &str, name: &str) -> Option<(String, String)> {
    let needle = format!("pub mod {name} {{");
    let start = source.find(&needle)?;
    let open = start + needle.len() - 1;
    let close = matching_brace(source, open)?;
    let body = source[open + 1..close].to_string();
    let mut next = String::new();
    next.push_str(&source[..start]);
    next.push_str("pub mod ");
    next.push_str(name);
    next.push_str(";\n");
    next.push_str(&source[close + 1..]);
    Some((next, body))
}

fn matching_brace(source: &str, open: usize) -> Option<usize> {
    let bytes = source.as_bytes();
    let mut i = open + 1;
    let mut depth = 1;
    while i < bytes.len() {
        if bytes[i] == b'/' && bytes.get(i + 1) == Some(&b'/') {
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if bytes[i] == b'/' && bytes.get(i + 1) == Some(&b'*') {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        if is_raw_string_start(bytes, i) {
            i = skip_raw_string(bytes, i)?;
            continue;
        }
        if bytes[i] == b'"' {
            i = skip_string(bytes, i)?;
            continue;
        }
        if bytes[i] == b'\'' {
            i = skip_char_or_lifetime(bytes, i);
            continue;
        }
        if bytes[i] == b'{' {
            depth += 1;
        } else if bytes[i] == b'}' {
            depth -= 1;
            if depth == 0 {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

fn is_raw_string_start(bytes: &[u8], i: usize) -> bool {
    if bytes[i] != b'r' {
        return false;
    }
    if i > 0 && is_ident(bytes[i - 1]) {
        return false;
    }
    let mut j = i + 1;
    while j < bytes.len() && bytes[j] == b'#' {
        j += 1;
    }
    j < bytes.len() && bytes[j] == b'"'
}

fn skip_raw_string(bytes: &[u8], start: usize) -> Option<usize> {
    let mut i = start + 1;
    let mut hashes = 0;
    while i < bytes.len() && bytes[i] == b'#' {
        hashes += 1;
        i += 1;
    }
    if i >= bytes.len() || bytes[i] != b'"' {
        return None;
    }
    i += 1;
    while i < bytes.len() {
        if bytes[i] == b'"' {
            let mut ok = true;
            for step in 1..=hashes {
                if bytes.get(i + step) != Some(&b'#') {
                    ok = false;
                    break;
                }
            }
            if ok {
                return Some(i + 1 + hashes);
            }
        }
        i += 1;
    }
    None
}

fn skip_string(bytes: &[u8], start: usize) -> Option<usize> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
            continue;
        }
        if bytes[i] == b'"' {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn skip_char_or_lifetime(bytes: &[u8], start: usize) -> usize {
    // A char literal is `'x'`, `'\n'`, or `'\u{...}'`. A lifetime is `'a`.
    let rest = &bytes[start + 1..];
    if rest.first() == Some(&b'\\') {
        let mut i = start + 2;
        if bytes.get(i) == Some(&b'u') && bytes.get(i + 1) == Some(&b'{') {
            i += 2;
            while i < bytes.len() && bytes[i] != b'}' {
                i += 1;
            }
            return (i + 2).min(bytes.len());
        }
        return (start + 4).min(bytes.len());
    }
    if rest.len() >= 2 && rest[1] == b'\'' {
        return start + 3;
    }
    start + 1
}

fn is_ident(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

fn append_hand_modules(src: &Path, lib: &mut String) {
    for name in HAND_MODULES {
        let file = src.join(format!("{name}.rs"));
        let directory = src.join(name).join("mod.rs");
        if !file.exists() && !directory.exists() {
            continue;
        }
        let declaration = format!("pub mod {name};");
        if lib.contains(&declaration) {
            continue;
        }
        if !lib.ends_with('\n') {
            lib.push('\n');
        }
        lib.push_str(&declaration);
        lib.push('\n');
    }
}

fn ensure_runtime_manifests(
    platform_dir: &Path,
    services_dir: &Path,
    sdk: &SdkStamp<'_>,
) -> anyhow::Result<()> {
    let platform_cargo = platform_dir.join("Cargo.toml");
    if !platform_cargo.exists() {
        fs::write(
            &platform_cargo,
            "[package]\nname = \"platform\"\nversion = \"0.1.0\"\nedition = \"2021\"\npublish = false\n\n[dependencies]\nshared = { path = \"../shared\" }\n",
        )?;
    }
    let services_cargo = services_dir.join("Cargo.toml");
    if !services_cargo.exists() {
        fs::write(
            &services_cargo,
            "[package]\nname = \"services\"\nversion = \"0.1.0\"\nedition = \"2021\"\npublish = false\n\n[dependencies]\nshared = { path = \"../shared\" }\nplatform = { path = \"../platform\" }\n",
        )?;
    }
    let platform_text = fs::read_to_string(&platform_cargo)?;
    let platform_next = upsert_dep(
        &platform_text,
        "[dependencies]",
        "shared",
        "shared = { path = \"../shared\" }",
    );
    let platform_next = upsert_dep(
        &platform_next,
        "[dependencies]",
        "serde",
        &format!(
            "serde = {{ version = \"{}\", features = [\"derive\"] }}",
            sdk.serde
        ),
    );
    if platform_next != platform_text {
        fs::write(&platform_cargo, platform_next)?;
    }
    let services_text = fs::read_to_string(&services_cargo)?;
    let mut services_next = upsert_dep(
        &services_text,
        "[dependencies]",
        "shared",
        "shared = { path = \"../shared\" }",
    );
    services_next = upsert_dep(
        &services_next,
        "[dependencies]",
        "platform",
        "platform = { path = \"../platform\" }",
    );
    services_next = upsert_dep(
        &services_next,
        "[dependencies]",
        "serde",
        &format!(
            "serde = {{ version = \"{}\", features = [\"derive\"] }}",
            sdk.serde
        ),
    );
    services_next = upsert_dep(
        &services_next,
        "[dependencies]",
        "serde_json",
        &format!("serde_json = \"{}\"", sdk.serde_json),
    );
    services_next = if let Some(version) = sdk.sdk_core {
        upsert_dep(
            &services_next,
            "[dependencies]",
            "geeknative-sdk-core",
            &cargo_dep("geeknative-sdk-core", version, sdk.sdk_core_path),
        )
    } else {
        prune_managed_sdks(&services_next)
    };
    if services_next != services_text {
        fs::write(&services_cargo, if services_next.ends_with('\n') { services_next } else { format!("{services_next}\n") })?;
    }
    Ok(())
}

/// Records the SDK version and rewrites the dependency pins in place.
fn stamp_cargo(logic_dir: &Path, sdk: &SdkStamp<'_>) -> anyhow::Result<()> {
    let path = logic_dir.join("Cargo.toml");
    let source = fs::read_to_string(&path)?;
    let next = upsert_dep(
        &stamp_manifest(&source, sdk)?,
        "[dependencies]",
        "shared",
        "shared = { path = \"../shared\" }",
    );
    let next = upsert_dep(
        &next,
        "[dependencies]",
        "services",
        "services = { path = \"../services\" }",
    );
    let next = if next.ends_with('\n') { next } else { format!("{next}\n") };
    if next != source {
        fs::write(path, next)?;
    }
    Ok(())
}

fn stamp_manifest(source: &str, sdk: &SdkStamp<'_>) -> anyhow::Result<String> {
    let source = strip_binding_deps(&prune_managed_sdks(source));
    let mut next = upsert_dep(
        &source,
        "[dependencies]",
        "serde",
        &format!(
            "serde = {{ version = \"{}\", features = [\"derive\"] }}",
            sdk.serde
        ),
    );
    next = upsert_dep(
        &next,
        "[dependencies]",
        "serde_json",
        &format!("serde_json = \"{}\"", sdk.serde_json),
    );
    if sdk.sdk_core.is_some() {
        for (name, crate_version) in sdk.crates {
            let path = sdk
                .crate_paths
                .iter()
                .find(|(crate_name, _)| *crate_name == *name)
                .map(|(_, path)| *path);
            next = upsert_dep(
                &next,
                "[dependencies]",
                name,
                &cargo_dep(name, crate_version, path),
            );
        }
    }
    next = stamp_logic_sdk(&next, sdk.version);
    if !next.ends_with('\n') {
        next.push('\n');
    }
    Ok(next)
}

fn upsert_dep(source: &str, section: &str, name: &str, line: &str) -> String {
    let section_header = format!("{section}\n");
    if let Some(sec_start) = source.find(&section_header) {
        let body_start = sec_start + section_header.len();
        let body_end = source[body_start..]
            .find("\n[")
            .map(|idx| body_start + idx + 1)
            .unwrap_or(source.len());
        let body = &source[body_start..body_end];
        let mut found = false;
        let mut rebuilt = String::new();
        for existing in body.split_inclusive('\n') {
            let trimmed = existing.trim_start();
            if is_dep_key(trimmed, name) {
                rebuilt.push_str(line);
                rebuilt.push('\n');
                found = true;
            } else {
                rebuilt.push_str(existing);
            }
        }
        if !found {
            let trimmed_end = rebuilt.trim_end_matches('\n');
            let trailing_newlines = rebuilt.len() - trimmed_end.len();
            let mut next_body = trimmed_end.to_string();
            if !next_body.is_empty() {
                next_body.push('\n');
            }
            next_body.push_str(line);
            for _ in 0..trailing_newlines.max(1) {
                next_body.push('\n');
            }
            rebuilt = next_body;
        }
        let mut out = String::new();
        out.push_str(&source[..body_start]);
        out.push_str(&rebuilt);
        out.push_str(&source[body_end..]);
        return out;
    }

    // Insert `[dependencies]` before the first `[target.` or `[package.metadata` section if present.
    let insert_at = source
        .find("\n[target.")
        .or_else(|| source.find("\n[package.metadata"))
        .map(|idx| idx + 1)
        .unwrap_or(source.len());
    let mut out = String::new();
    let head = source[..insert_at].trim_end();
    out.push_str(head);
    out.push_str("\n\n");
    out.push_str(section);
    out.push('\n');
    out.push_str(line);
    out.push('\n');
    let tail = source[insert_at..].trim_start_matches('\n');
    if !tail.is_empty() {
        out.push('\n');
        out.push_str(tail);
    }
    out
}

fn cargo_dep(name: &str, version: &str, path: Option<&str>) -> String {
    match path {
        Some(path) => format!("{name} = {{ version = \"{version}\", path = \"{path}\" }}"),
        None => format!("{name} = \"{version}\""),
    }
}

fn is_dep_key(trimmed_line: &str, name: &str) -> bool {
    let Some(rest) = trimmed_line.strip_prefix(name) else {
        return false;
    };
    let rest = rest.trim_start();
    rest.starts_with('=')
}

fn prune_managed_sdks(source: &str) -> String {
    let mut out = String::new();
    for line in source.split_inclusive('\n') {
        if is_managed_sdk_dep(line) {
            continue;
        }
        out.push_str(line);
    }
    out
}

fn is_managed_sdk_dep(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.contains("../.geeknative/sdks/") {
        return true;
    }
    let Some(name) = trimmed.split('=').next() else {
        return false;
    };
    let name = name.trim();
    name.starts_with("geeknative-") && !name.contains(' ') && !name.contains('/')
}

fn stamp_logic_sdk(source: &str, version: &str) -> String {
    const KEY: &str = "logic-sdk = \"";
    if let Some(start) = source.find(KEY) {
        let value_start = start + KEY.len();
        let end = source[value_start..]
            .find('"')
            .unwrap_or(source.len() - value_start);
        let mut out = String::new();
        out.push_str(&source[..value_start]);
        out.push_str(version);
        out.push_str(&source[value_start + end..]);
        return out;
    }
    let line = format!("logic-sdk = \"{version}\"\n");
    if let Some(header) = source.find("[package.metadata.geeknative]\n") {
        let insert = header + "[package.metadata.geeknative]\n".len();
        let mut out = String::new();
        out.push_str(&source[..insert]);
        out.push_str(&line);
        out.push_str(&source[insert..]);
        return out;
    }
    let mut out = source.trim_end().to_string();
    out.push_str("\n\n[package.metadata.geeknative]\n");
    out.push_str(&line);
    out
}

const SDK_FACADE: &str = "pub mod sdk {\n    pub use services::*;\n}\n";

const BINDING_DEPS: &[&str] = &[
    "uniffi",
    "async-trait",
    "wasm-bindgen",
    "wasm-bindgen-futures",
    "js-sys",
];

fn strip_binding_deps(source: &str) -> String {
    let mut out = String::new();
    for line in source.split_inclusive('\n') {
        if BINDING_DEPS.iter().any(|name| is_dep_key(line.trim(), name)) {
            continue;
        }
        out.push_str(line);
    }
    out
}

fn stamp_binding_manifests(ffi_dir: &Path, wasm_dir: &Path, sdk: &SdkStamp<'_>) -> anyhow::Result<()> {
    let ffi_cargo = ffi_dir.join("Cargo.toml");
    if !ffi_cargo.exists() {
        fs::write(
            &ffi_cargo,
            "[package]\nname = \"logic-ffi\"\nversion = \"0.1.0\"\nedition = \"2021\"\npublish = false\n\n[lib]\nname = \"logic\"\ncrate-type = [\"lib\", \"cdylib\", \"staticlib\"]\n\n[dependencies]\napp = { path = \"../../crates/app\" }\n",
        )?;
    }
    let wasm_cargo = wasm_dir.join("Cargo.toml");
    if !wasm_cargo.exists() {
        fs::write(
            &wasm_cargo,
            "[package]\nname = \"logic-wasm\"\nversion = \"0.1.0\"\nedition = \"2021\"\npublish = false\n\n[lib]\nname = \"logic_wasm\"\ncrate-type = [\"cdylib\", \"rlib\"]\n\n[dependencies]\napp = { path = \"../../crates/app\" }\n",
        )?;
    }
    write_if_changed(&ffi_cargo, &stamp_ffi_manifest(&fs::read_to_string(&ffi_cargo)?, sdk))?;
    write_if_changed(&wasm_cargo, &stamp_wasm_manifest(&fs::read_to_string(&wasm_cargo)?, sdk))?;
    Ok(())
}

fn write_if_changed(path: &Path, next: &str) -> anyhow::Result<()> {
    let current = fs::read_to_string(path).unwrap_or_default();
    if current != next {
        fs::write(path, next)?;
    }
    Ok(())
}

fn stamp_ffi_manifest(source: &str, sdk: &SdkStamp<'_>) -> String {
    let mut next = upsert_dep(source, "[dependencies]", "app", "app = { path = \"../../crates/app\" }");
    next = upsert_dep(
        &next,
        "[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]",
        "uniffi",
        &format!("uniffi = \"{}\"", sdk.uniffi),
    );
    next = upsert_dep(
        &next,
        "[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]",
        "async-trait",
        &format!("async-trait = \"{}\"", sdk.async_trait),
    );
    if !next.ends_with('\n') {
        next.push('\n');
    }
    next
}

fn stamp_wasm_manifest(source: &str, sdk: &SdkStamp<'_>) -> String {
    let mut next = upsert_dep(source, "[dependencies]", "app", "app = { path = \"../../crates/app\" }");
    next = upsert_dep(
        &next,
        "[dependencies]",
        "serde_json",
        &format!("serde_json = \"{}\"", sdk.serde_json),
    );
    next = upsert_dep(
        &next,
        "[target.'cfg(target_arch = \"wasm32\")'.dependencies]",
        "wasm-bindgen",
        &format!("wasm-bindgen = \"{}\"", sdk.wasm_bindgen),
    );
    next = upsert_dep(
        &next,
        "[target.'cfg(target_arch = \"wasm32\")'.dependencies]",
        "wasm-bindgen-futures",
        &format!("wasm-bindgen-futures = \"{}\"", sdk.wasm_bindgen_futures),
    );
    next = upsert_dep(
        &next,
        "[target.'cfg(target_arch = \"wasm32\")'.dependencies]",
        "js-sys",
        &format!("js-sys = \"{}\"", sdk.js_sys),
    );
    if !next.ends_with('\n') {
        next.push('\n');
    }
    next
}

fn ensure_workspace_members(workspace: &Path) -> anyhow::Result<()> {
    let path = workspace.join("Cargo.toml");
    if !path.exists() {
        return Ok(());
    }
    let text = fs::read_to_string(&path)?;
    if text.contains("\"bindings/ffi\"") && text.contains("\"bindings/wasm\"") {
        return Ok(());
    }
    let Some(members) = text.find("members") else {
        return Ok(());
    };
    let Some(open) = text[members..].find('[') else {
        return Ok(());
    };
    let insert_at = members + open + 1;
    let mut next = String::new();
    next.push_str(&text[..insert_at]);
    if !text.contains("\"bindings/ffi\"") {
        next.push_str("\n    \"bindings/ffi\",");
    }
    if !text.contains("\"bindings/wasm\"") {
        next.push_str("\n    \"bindings/wasm\",");
    }
    next.push_str(&text[insert_at..]);
    fs::write(path, next)?;
    Ok(())
}

fn ensure_bridge(source: &str, logic_dir: &Path) -> anyhow::Result<()> {
    let mut updated = source
        .replace("#[cfg(not(target_arch = \"wasm32\"))]\nuniffi::setup_scaffolding!();\n", "")
        .replace("uniffi::setup_scaffolding!();\n", "")
        .replace("pub mod glue;\n", "")
        .replace("mod glue;\n", "");
    if !updated.ends_with('\n') {
        updated.push('\n');
    }
    let has_facade = updated.contains("pub mod sdk {");
    let has_sdk = has_facade || updated.contains("pub mod sdk;") || updated.contains("mod sdk;");
    if has_sdk && !has_facade {
        updated = updated
            .replace("pub mod sdk;\n", SDK_FACADE)
            .replace("mod sdk;\n", SDK_FACADE);
    } else if !has_sdk {
        updated.push_str(SDK_FACADE);
    }
    if updated != source {
        fs::write(logic_dir.join("src").join("lib.rs"), updated)?;
    }
    Ok(())
}

fn uniffi_toml() -> &'static str {
    r#"[bindings.kotlin]
package_name = "app.generated"
cdylib_name = "logic"
android = true

[bindings.swift]
cdylib_name = "logic"
module_name = "Logic"
ffi_module_name = "LogicFFI"
ffi_module_filename = "LogicFFI"
"#
}

fn ffi_glue(abi: &Abi, version: &str) -> String {
    format!(
        "//! GENERATED by geeknative from core/crates/app/src/lib.rs. SDK {version}. Do not edit: change Rust in core/, then run `make gen`.\n#![allow(dead_code)]\n\n{native}",
        native = native_rs(abi),
    )
}

fn wasm_glue(abi: &Abi, version: &str) -> String {
    format!(
        "//! GENERATED by geeknative from core/crates/app/src/lib.rs. SDK {version}. Do not edit: change Rust in core/, then run `make gen`.\n#![allow(dead_code)]\n\n{web}",
        web = web_rs(abi),
    )
}

fn item_path(module_path: &[String], name: &str) -> String {
    if module_path.is_empty() {
        format!("app::{name}")
    } else {
        format!("app::{}::{name}", module_path.join("::"))
    }
}

fn native_rs(abi: &Abi) -> String {
    let mut out = String::from("//! UniFFI wrappers for sync and async Rust functions.\n\n");
    out.push_str(native_sdk_bridge());
    for strukt in &abi.structs {
        out.push_str(&native_struct(strukt));
    }
    for enm in &abi.enums {
        out.push_str(&native_enum(enm));
    }
    for object in &abi.objects {
        out.push_str(&native_object(object));
    }
    for func in &abi.functions {
        out.push_str(&native_fn(func));
    }
    out
}

fn web_rs(abi: &Abi) -> String {
    let mut out = String::from(
        "//! wasm-bindgen wrappers for sync and async Rust functions.\n\nuse wasm_bindgen::prelude::*;\n\n",
    );
    out.push_str(web_sdk_bridge());
    for strukt in &abi.structs {
        out.push_str(&web_struct(strukt));
    }
    for enm in &abi.enums {
        out.push_str(&web_enum(enm));
    }
    for object in &abi.objects {
        out.push_str(&web_object(object));
    }
    for func in &abi.functions {
        out.push_str(&web_fn(func));
    }
    out
}

fn native_struct(strukt: &Struct) -> String {
    let target = item_path(&strukt.module_path, &strukt.name);
    let fields = strukt
        .fields
        .iter()
        .map(|field| format!("    pub {}: {},", field.name, rust_ty(&field.ty)))
        .collect::<Vec<_>>()
        .join("\n");
    let into_fields = strukt
        .fields
        .iter()
        .map(|field| {
            format!(
                "            {}: {},",
                field.name,
                expr_into(&format!("self.{}", field.name), &field.ty)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let from_fields = strukt
        .fields
        .iter()
        .map(|field| {
            format!(
                "            {}: {},",
                field.name,
                expr_from(&format!("value.{}", field.name), &field.ty)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        r#"#[derive(uniffi::Record)]
pub struct {name} {{
{fields}
}}

impl {name} {{
    fn into_logic(self) -> {target} {{
        {target} {{
{into_fields}
        }}
    }}

    fn from_logic(value: {target}) -> Self {{
        Self {{
{from_fields}
        }}
    }}
}}

"#,
        name = strukt.name
    )
}

fn native_enum(enm: &Enum) -> String {
    let target = item_path(&enm.module_path, &enm.name);
    let derive = if enm.error {
        "Debug, uniffi::Error"
    } else {
        "uniffi::Enum"
    };
    let variants = enm
        .variants
        .iter()
        .map(|variant| {
            if variant.fields.is_empty() {
                format!("    {},", variant.name)
            } else {
                let fields = variant
                    .fields
                    .iter()
                    .map(|field| format!("{}: {}", field.name, rust_ty(&field.ty)))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("    {} {{ {fields} }},", variant.name)
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let into_arms = enm
        .variants
        .iter()
        .map(|variant| {
            if variant.fields.is_empty() {
                format!("            Self::{} => {target}::{},", variant.name, variant.name)
            } else {
                let names = variant
                    .fields
                    .iter()
                    .map(|field| field.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                let assigned = variant
                    .fields
                    .iter()
                    .map(|field| format!("{}: {}", field.name, expr_into(&field.name, &field.ty)))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!(
                    "            Self::{} {{ {names} }} => {target}::{} {{ {assigned} }},",
                    variant.name, variant.name
                )
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let from_arms = enm
        .variants
        .iter()
        .map(|variant| {
            if variant.fields.is_empty() {
                format!("            {target}::{} => Self::{},", variant.name, variant.name)
            } else {
                let names = variant
                    .fields
                    .iter()
                    .map(|field| field.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                let assigned = variant
                    .fields
                    .iter()
                    .map(|field| format!("{}: {}", field.name, expr_from(&field.name, &field.ty)))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!(
                    "            {target}::{} {{ {names} }} => Self::{} {{ {assigned} }},",
                    variant.name, variant.name
                )
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let display = if enm.error {
        let arms = enm
            .variants
            .iter()
            .map(|variant| {
                if variant.fields.is_empty() {
                    format!(
                        "            Self::{} => write!(f, \"{}\"),",
                        variant.name, variant.name
                    )
                } else {
                    let names = variant
                        .fields
                        .iter()
                        .map(|field| field.name.as_str())
                        .collect::<Vec<_>>()
                        .join(", ");
                    format!(
                        "            Self::{} {{ {names} }} => write!(f, \"{}\"),",
                        variant.name, variant.name
                    )
                }
            })
            .collect::<Vec<_>>()
            .join("\n");
        format!(
            r#"
impl std::fmt::Display for {name} {{
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {{
        match self {{
{arms}
        }}
    }}
}}
"#,
            name = enm.name
        )
    } else {
        String::new()
    };
    format!(
        r#"#[derive({derive})]
pub enum {name} {{
{variants}
}}
{display}
impl {name} {{
    fn into_logic(self) -> {target} {{
        match self {{
{into_arms}
        }}
    }}

    fn from_logic(value: {target}) -> Self {{
        match value {{
{from_arms}
        }}
    }}
}}

"#,
        name = enm.name
    )
}

fn native_object(object: &Object) -> String {
    let mut methods = String::new();
    for method in &object.methods {
        methods.push_str(&native_method(object, method));
    }
    format!(
        r#"#[derive(uniffi::Object)]
pub struct {name} {{
    inner: std::sync::Mutex<app::{name}>,
}}

#[uniffi::export]
impl {name} {{
{methods}}}

"#,
        name = object.name
    )
}

fn native_method(object: &Object, method: &Method) -> String {
    let args = method
        .args
        .iter()
        .map(|arg| format!("{}: {}", arg.name, rust_ty(&arg.ty)))
        .collect::<Vec<_>>()
        .join(", ");
    let call_args = method
        .args
        .iter()
        .map(|arg| call_arg(&arg.name, &arg.ty))
        .collect::<Vec<_>>()
        .join(", ");
    if method.kind == MethodKind::Constructor {
        let params = if args.is_empty() { String::new() } else { args };
        return format!(
            "    #[uniffi::constructor]\n    pub fn new({params}) -> Self {{\n        Self {{ inner: std::sync::Mutex::new(app::{name}::new({call_args})) }}\n    }}\n\n",
            name = object.name
        );
    }
    let ret = method
        .ret
        .as_ref()
        .map(|ty| format!(" -> {}", rust_ty(ty)))
        .unwrap_or_default();
    let call = format!("guard.{}({call_args})", method.name);
    let body = match &method.ret {
        Some(Type::Result { ok, err }) => {
            logged_result(&call, ok, err, LoggedResult::Native, &format!("{}::{}", object.name, method.name))
        }
        Some(ty) => expr_from(&call, ty),
        None => call,
    };
    let binding = if method.kind == MethodKind::Mut { "let mut guard" } else { "let guard" };
    format!(
        "    pub fn {name}(&self{args_tail}){ret} {{\n        {binding} = self.inner.lock().expect(\"logic store\");\n        {body}\n    }}\n\n",
        name = method.name,
        args_tail = if args.is_empty() { String::new() } else { format!(", {args}") }
    )
}

fn web_object(object: &Object) -> String {
    let mut methods = String::new();
    for method in &object.methods {
        methods.push_str(&web_method(object, method));
    }
    format!(
        r#"#[wasm_bindgen]
pub struct {name} {{
    inner: app::{name},
}}

#[wasm_bindgen]
impl {name} {{
{methods}}}

"#,
        name = object.name
    )
}

fn web_method(object: &Object, method: &Method) -> String {
    let args = method
        .args
        .iter()
        .map(|arg| format!("{}: {}", arg.name, wasm_ty(&arg.ty)))
        .collect::<Vec<_>>()
        .join(", ");
    let call_args = method
        .args
        .iter()
        .map(|arg| call_arg(&arg.name, &arg.ty))
        .collect::<Vec<_>>()
        .join(", ");
    if method.kind == MethodKind::Constructor {
        return format!(
            "    #[wasm_bindgen(constructor)]\n    pub fn new({args}) -> {name} {{\n        Self {{ inner: app::{name}::new({call_args}) }}\n    }}\n\n",
            name = object.name
        );
    }
    let recv = match method.kind {
        MethodKind::Mut => "&mut self",
        MethodKind::Ref | MethodKind::Constructor => "&self",
    };
    let call = format!("self.inner.{}({call_args})", method.name);
    let (ret, body) = match &method.ret {
        Some(Type::Result { ok, err }) => (
            format!(" -> Result<{}, JsValue>", wasm_ty(ok)),
            logged_result(&call, ok, err, LoggedResult::JsDebug, &format!("{}::{}", object.name, method.name)),
        ),
        Some(ty) => (format!(" -> {}", wasm_ty(ty)), expr_from(&call, ty)),
        None => (String::new(), call),
    };
    let args_tail = if args.is_empty() { String::new() } else { format!(", {args}") };
    format!(
        "    #[wasm_bindgen(js_name = {js})]\n    pub fn {name}({recv}{args_tail}){ret} {{\n        {body}\n    }}\n\n",
        js = js_name(&method.name),
        name = method.name
    )
}

fn native_fn(func: &Function) -> String {
    let target = item_path(&func.module_path, &func.name);
    let args = func
        .args
        .iter()
        .map(|arg| format!("{}: {}", arg.name, rust_ty(&arg.ty)))
        .collect::<Vec<_>>()
        .join(", ");
    let call_args = func
        .args
        .iter()
        .map(|arg| call_arg(&arg.name, &arg.ty))
        .collect::<Vec<_>>()
        .join(", ");
    let ret = func
        .ret
        .as_ref()
        .map(|ty| format!(" -> {}", rust_ty(ty)))
        .unwrap_or_default();
    let async_kw = if func.is_async { "async " } else { "" };
    let await_suffix = if func.is_async { ".await" } else { "" };
    let call = format!("{target}({call_args}){await_suffix}");
    let body = match &func.ret {
        Some(Type::Result { ok, err }) => logged_result(&call, ok, err, LoggedResult::Native, &func.name),
        Some(ty) => expr_from(&call, ty),
        None => call,
    };
    format!(
        "#[uniffi::export]\npub {async_kw}fn {name}({args}){ret} {{\n    {body}\n}}\n\n",
        name = func.name
    )
}

fn web_struct(strukt: &Struct) -> String {
    let target = item_path(&strukt.module_path, &strukt.name);
    let stored = strukt
        .fields
        .iter()
        .map(|field| format!("    {}: {},", field.name, rust_ty(&field.ty)))
        .collect::<Vec<_>>()
        .join("\n");
    let params = strukt
        .fields
        .iter()
        .map(|field| format!("{}: {}", field.name, wasm_ty(&field.ty)))
        .collect::<Vec<_>>()
        .join(", ");
    // The field already has the wasm type. Conversion to the logic type happens in into_logic.
    let init = strukt
        .fields
        .iter()
        .map(|field| format!("            {}: {},", field.name, field.name))
        .collect::<Vec<_>>()
        .join("\n");
    let getters = strukt
        .fields
        .iter()
        .map(|field| {
            let ty = wasm_ty(&field.ty);
            let body = format!("self.{}.clone()", field.name);
            format!(
                "    #[wasm_bindgen(getter)]\n    pub fn {}(&self) -> {ty} {{\n        {body}\n    }}\n",
                field.name
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let into_fields = strukt
        .fields
        .iter()
        .map(|field| {
            format!(
                "            {}: {},",
                field.name,
                expr_into(&format!("self.{}", field.name), &field.ty)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    let from_fields = strukt
        .fields
        .iter()
        .map(|field| {
            format!(
                "            {}: {},",
                field.name,
                expr_from(&format!("value.{}", field.name), &field.ty)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        r#"#[derive(Clone)]
#[wasm_bindgen]
pub struct {name} {{
{stored}
}}

#[wasm_bindgen]
impl {name} {{
    #[wasm_bindgen(constructor)]
    pub fn new({params}) -> {name} {{
        Self {{
{init}
        }}
    }}

{getters}
}}

impl {name} {{
    fn into_logic(self) -> {target} {{
        {target} {{
{into_fields}
        }}
    }}

    fn from_logic(value: {target}) -> Self {{
        Self {{
{from_fields}
        }}
    }}
}}

"#,
        name = strukt.name
    )
}

fn web_enum(enm: &Enum) -> String {
    let target = item_path(&enm.module_path, &enm.name);
    let data = enm
        .variants
        .iter()
        .any(|variant| !variant.fields.is_empty());
    if !data && !enm.error {
        let variants = enm
            .variants
            .iter()
            .map(|variant| format!("    {},", variant.name))
            .collect::<Vec<_>>()
            .join("\n");
        let into_arms = enm
            .variants
            .iter()
            .map(|variant| format!("            Self::{} => {target}::{},", variant.name, variant.name))
            .collect::<Vec<_>>()
            .join("\n");
        let from_arms = enm
            .variants
            .iter()
            .map(|variant| format!("            {target}::{} => Self::{},", variant.name, variant.name))
            .collect::<Vec<_>>()
            .join("\n");
        return format!(
            r#"#[derive(Clone, Copy, Debug)]
#[wasm_bindgen]
pub enum {name} {{
{variants}
}}

impl {name} {{
    fn into_logic(self) -> {target} {{
        match self {{
{into_arms}
        }}
    }}

    fn from_logic(value: {target}) -> Self {{
        match value {{
{from_arms}
        }}
    }}
}}

"#,
            name = enm.name
        );
    }
    // Data-carrying and error enums become a tag plus the variant fields.
    let mut field_names = Vec::new();
    for variant in &enm.variants {
        for field in &variant.fields {
            if !field_names.iter().any(|(name, _)| name == &field.name) {
                field_names.push((field.name.clone(), field.ty.clone()));
            }
        }
    }
    let stored = field_names
        .iter()
        .map(|(name, ty)| format!("    {name}: Option<{}>,", rust_ty(ty)))
        .collect::<Vec<_>>()
        .join("\n");
    let getters = std::iter::once(
        "    #[wasm_bindgen(getter)]\n    pub fn tag(&self) -> String {\n        self.tag.clone()\n    }\n"
            .to_string(),
    )
    .chain(field_names.iter().map(|(name, ty)| {
        format!(
            "    #[wasm_bindgen(getter)]\n    pub fn {name}(&self) -> Option<{}> {{\n        self.{name}.clone()\n    }}\n",
            wasm_ty(ty)
        )
    }))
    .collect::<Vec<_>>()
    .join("\n");
    let into_arms = enm
        .variants
        .iter()
        .map(|variant| {
            let tag = &variant.name;
            if variant.fields.is_empty() {
                format!("            \"{tag}\" => {target}::{tag},")
            } else {
                let assigned = variant
                    .fields
                    .iter()
                    .map(|field| {
                        format!(
                            "{}: {}",
                            field.name,
                            expr_into(
                                &format!("self.{}.clone().expect(\"{}\")", field.name, field.name),
                                &field.ty
                            )
                        )
                    })
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("            \"{tag}\" => {target}::{tag} {{ {assigned} }},")
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let from_arms = enm
        .variants
        .iter()
        .map(|variant| {
            let defaults = field_names
                .iter()
                .map(|(name, _)| {
                    let value = variant
                        .fields
                        .iter()
                        .find(|field| &field.name == name)
                        .map(|field| format!("Some({})", expr_from(name, &field.ty)))
                        .unwrap_or_else(|| "None".into());
                    format!("{name}: {value}")
                })
                .collect::<Vec<_>>()
                .join(", ");
            if variant.fields.is_empty() {
                format!(
                    "            {target}::{tag} => Self {{ tag: \"{tag}\".into(), {defaults} }},",
                    tag = variant.name
                )
            } else {
                let names = variant
                    .fields
                    .iter()
                    .map(|field| field.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                format!(
                    "            {target}::{tag} {{ {names} }} => Self {{ tag: \"{tag}\".into(), {defaults} }},",
                    tag = variant.name
                )
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    let into_js_error = if enm.error {
        let prop_setters = field_names
            .iter()
            .map(|(name, _)| {
                format!(
                    "        if let Some(val) = self.{name}.clone() {{\n            let _ = js_sys::Reflect::set(&err, &JsValue::from_str(\"{name}\"), &JsValue::from(val));\n        }}"
                )
            })
            .collect::<Vec<_>>()
            .join("\n");
        let body = if prop_setters.is_empty() {
            String::new()
        } else {
            format!("\n{prop_setters}")
        };
        format!(
            r#"
    fn into_js_error(self) -> JsValue {{
        let err = js_sys::Error::new(&format!("{name}::{{}}", self.tag));
        let _ = js_sys::Reflect::set(&err, &JsValue::from_str("name"), &JsValue::from_str("{name}"));
        let _ = js_sys::Reflect::set(&err, &JsValue::from_str("tag"), &JsValue::from_str(&self.tag));{body}
        err.into()
    }}
"#,
            name = enm.name
        )
    } else {
        String::new()
    };
    format!(
        r#"#[derive(Clone, Debug)]
#[wasm_bindgen]
pub struct {name} {{
    tag: String,
{stored}
}}

#[wasm_bindgen]
impl {name} {{
{getters}
}}

impl {name} {{
    fn into_logic(self) -> {target} {{
        match self.tag.as_str() {{
{into_arms}
            other => panic!("unknown {name} variant {{other}}"),
        }}
    }}

    fn from_logic(value: {target}) -> Self {{
        match value {{
{from_arms}
        }}
    }}
{into_js_error}}}

"#,
        name = enm.name
    )
}

fn web_fn(func: &Function) -> String {
    let target = item_path(&func.module_path, &func.name);
    let args = func
        .args
        .iter()
        .map(|arg| format!("{}: {}", arg.name, wasm_ty(&arg.ty)))
        .collect::<Vec<_>>()
        .join(", ");
    let call_args = func
        .args
        .iter()
        .map(|arg| call_arg(&arg.name, &arg.ty))
        .collect::<Vec<_>>()
        .join(", ");
    let async_kw = if func.is_async { "async " } else { "" };
    let await_suffix = if func.is_async { ".await" } else { "" };
    let call = format!("{target}({call_args}){await_suffix}");
    let (ret, body) = match &func.ret {
        Some(Type::Result { ok, err }) => (
            format!(" -> Result<{}, JsValue>", wasm_ty(ok)),
            logged_result(&call, ok, err, LoggedResult::JsError, &func.name),
        ),
        Some(ty) => (format!(" -> {}", wasm_ty(ty)), expr_from(&call, ty)),
        None => (String::new(), call),
    };
    format!(
        "#[wasm_bindgen(js_name = {js})]\npub {async_kw}fn {name}({args}){ret} {{\n    {body}\n}}\n\n",
        js = js_name(&func.name),
        name = func.name
    )
}

/// `format_greeting` becomes `formatGreeting`, matching the UniFFI bindings.
fn js_name(name: &str) -> String {
    let mut out = String::new();
    let mut upper = false;
    for ch in name.chars() {
        if ch == '_' {
            upper = true;
        } else if upper {
            out.extend(ch.to_uppercase());
            upper = false;
        } else {
            out.push(ch);
        }
    }
    out
}

fn rust_ty(ty: &Type) -> String {
    match ty {
        Type::Bool => "bool".into(),
        Type::I32 => "i32".into(),
        Type::I64 => "i64".into(),
        Type::F64 => "f64".into(),
        Type::Unit => "()".into(),
        Type::String | Type::Str => "String".into(),
        Type::Option { inner } => format!("Option<{}>", rust_ty(inner)),
        Type::Vec { inner } => format!("Vec<{}>", rust_ty(inner)),
        Type::Result { ok, err } => format!("Result<{}, {err}>", rust_ty(ok)),
        Type::Record { name } | Type::Enum { name } => name.clone(),
    }
}

/// Types wasm-bindgen can pass. Strings are cloned at the boundary.
fn wasm_ty(ty: &Type) -> String {
    match ty {
        Type::Str => "String".into(),
        Type::Option { inner } => format!("Option<{}>", wasm_ty(inner)),
        Type::Vec { inner } => format!("Vec<{}>", wasm_ty(inner)),
        other => rust_ty(other),
    }
}

fn call_arg(name: &str, ty: &Type) -> String {
    let owned = expr_into(name, ty);
    if matches!(ty, Type::Str) {
        format!("&({owned})")
    } else {
        owned
    }
}

fn expr_into(expr: &str, ty: &Type) -> String {
    match ty {
        Type::Bool | Type::I32 | Type::I64 | Type::F64 | Type::Unit | Type::String | Type::Str => expr.into(),
        Type::Option { inner } => format!("{expr}.map(|value| {})", expr_into("value", inner)),
        Type::Vec { inner } => format!(
            "{expr}.into_iter().map(|value| {}).collect()",
            expr_into("value", inner)
        ),
        Type::Record { name } | Type::Enum { name } => format!("{name}::into_logic({expr})"),
        Type::Result { ok, err } => format!(
            "{expr}.map(|value| {}).map_err({err}::from_logic)",
            expr_into("value", ok)
        ),
    }
}

enum LoggedResult {
    Native,
    JsError,
    JsDebug,
}

/// Converts a `Result` at the bridge and logs it once for the `make run` terminal.
fn logged_result(call: &str, ok: &Type, err: &str, kind: LoggedResult, at: &str) -> String {
    let ok_expr = expr_from("value", ok);
    let tail = match kind {
        LoggedResult::Native => "mapped",
        LoggedResult::JsError => "mapped.into_js_error()",
        LoggedResult::JsDebug => "JsValue::from_str(&format!(\"{:?}\", mapped))",
    };
    format!(
        "{call}.map(|value| {ok_expr}).map_err(|err| {{ let mapped = {err}::from_logic(err); app::sdk::note_boundary(&mapped, \"{at}\"); {tail} }})"
    )
}

fn expr_from(expr: &str, ty: &Type) -> String {
    match ty {
        Type::Bool | Type::I32 | Type::I64 | Type::F64 | Type::Unit | Type::String | Type::Str => expr.into(),
        Type::Option { inner } => format!("{expr}.map(|value| {})", expr_from("value", inner)),
        Type::Vec { inner } => format!(
            "{expr}.into_iter().map(|value| {}).collect()",
            expr_from("value", inner)
        ),
        Type::Record { name } | Type::Enum { name } => format!("{name}::from_logic({expr})"),
        Type::Result { ok, err } => format!(
            "{expr}.map(|value| {}).map_err({err}::from_logic)",
            expr_from("value", ok)
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = "[package]\nname = \"logic\"\nversion = \"0.1.0\"\n\n[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]\nuniffi = \"=0.33.0\"\n\n[target.'cfg(target_arch = \"wasm32\")'.dependencies]\nwasm-bindgen = \"=0.2.130\"\n";

    fn sdk<'a>() -> SdkStamp<'a> {
        SdkStamp {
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
        }
    }

    #[test]
    fn stamps_the_sdk_once() {
        let once = stamp_manifest(APP, &sdk()).unwrap();
        assert!(once.contains("logic-sdk = \"0.1.0\"\n"));
        assert!(once.contains("serde = { version = \"1\", features = [\"derive\"] }"));
        assert!(once.contains("serde_json = \"1\""));
        assert!(!once.contains("uniffi ="));
        assert!(!once.contains("wasm-bindgen ="));
        assert_eq!(stamp_manifest(&once, &sdk()).unwrap(), once);
        let ffi = "[package]\nname = \"logic-ffi\"\nversion = \"0.1.0\"\n\n[dependencies]\napp = { path = \"../../crates/app\" }\n\n[target.'cfg(not(target_arch = \"wasm32\"))'.dependencies]\nuniffi = \"=0.33.0\"\nasync-trait = \"0.1\"\n";
        let wasm = "[package]\nname = \"logic-wasm\"\nversion = \"0.1.0\"\n\n[dependencies]\napp = { path = \"../../crates/app\" }\n\n[target.'cfg(target_arch = \"wasm32\")'.dependencies]\nwasm-bindgen = \"=0.2.130\"\nwasm-bindgen-futures = \"=0.4.80\"\njs-sys = \"=0.3.107\"\n";
        let newer = SdkStamp {
            version: "0.2.0",
            uniffi: "=0.34.0",
            wasm_bindgen: "=0.2.131",
            wasm_bindgen_futures: "=0.4.81",
            js_sys: "=0.3.108",
            serde: "1",
            serde_json: "1",
            async_trait: "0.1",
            sdks: &[],
            sdk_core: None,
            sdk_core_path: None,
            crates: &[],
            crate_paths: &[],
        };
        let next = stamp_manifest(&once, &newer).unwrap();
        assert!(next.contains("logic-sdk = \"0.2.0\""));
        assert_eq!(next.matches("logic-sdk").count(), 1);
        let ffi_next = stamp_ffi_manifest(ffi, &newer);
        let wasm_next = stamp_wasm_manifest(wasm, &newer);
        assert!(ffi_next.contains("uniffi = \"=0.34.0\""));
        assert!(wasm_next.contains("wasm-bindgen = \"=0.2.131\""));
        assert!(wasm_next.contains("wasm-bindgen-futures = \"=0.4.81\""));
        assert!(wasm_next.contains("js-sys = \"=0.3.108\""));
    }

    #[test]
    fn stamps_and_prunes_declared_sdks() {
        let sdks = vec!["location".to_string()];
        let crates = [("geeknative-location", "0.1.0")];
        let mut with_sdk = sdk();
        with_sdk.sdks = &sdks;
        with_sdk.sdk_core = Some("0.1.0");
        with_sdk.crates = &crates;
        let stamped = stamp_manifest(APP, &with_sdk).unwrap();
        assert!(!stamped.contains("geeknative-sdk-core"));
        assert!(stamped.contains("geeknative-location = \"0.1.0\""));
        assert!(!stamped.contains(".geeknative/sdks/"));
        assert_eq!(stamp_manifest(&stamped, &with_sdk).unwrap(), stamped);

        let pruned = stamp_manifest(&stamped, &sdk()).unwrap();
        assert!(!pruned.contains("geeknative-sdk-core"));
        assert!(!pruned.contains("geeknative-location"));

        let paths = [("geeknative-location", "../geeknative-location")];
        with_sdk.sdk_core_path = Some("../geeknative/logic/sdk-core");
        with_sdk.crate_paths = &paths;
        let linked = stamp_manifest(APP, &with_sdk).unwrap();
        assert!(!linked.contains("geeknative-sdk-core"));
        assert!(linked.contains(
            "geeknative-location = { version = \"0.1.0\", path = \"../geeknative-location\" }"
        ));
        assert!(!stamp_manifest(&linked, &sdk()).unwrap().contains("geeknative-location"));
    }

    #[test]
    fn splits_the_runtime_without_swallowing_raw_strings() {
        let source = sdk_rs("0.1.0", false);
        let (without_http, http) = take_inline_module(&source, "http").unwrap();
        assert!(without_http.contains("pub mod http;\n"));
        assert!(!without_http.contains("pub mod http {"));
        assert!(http.contains("pub fn get"));
        let (without_ws, ws) = take_inline_module(&without_http, "ws").unwrap();
        assert!(without_ws.contains("pub mod ws;\n"));
        assert!(ws.contains("r#\"{\"token\":\"sekret\",\"type\":\"auth\"}\"#"));
        assert!(take_inline_module(&without_ws, "missing").is_none());
    }
}
