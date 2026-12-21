use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use syn::{Fields, Item, Type as SynType, Visibility};

use crate::abi::{Abi, Arg, Enum, Field, Function, Method, MethodKind, Object, Struct, Type, Variant};

struct ParsedModule {
    path: Vec<String>,
    file: syn::File,
}

/// Reads `src/lib.rs`, any `pub mod <name>;` submodules, and items a root
/// `pub use` re-exports from a module declared in that file.
///
/// A feature file is `mod settings; pub use settings::*;`. Those items are
/// exported at the crate root (`crate::SettingsStore`). A `pub mod` keeps its
/// module path (`crate::posts::list_posts`). A private module that `lib.rs`
/// does not re-export stays off the bridge.
pub fn scan_crate(src_dir: &Path) -> anyhow::Result<Abi> {
    let root_path = src_dir.join("lib.rs");
    let source = fs::read_to_string(&root_path)?;
    let mut modules = Vec::new();
    collect_modules(src_dir, &root_path, Vec::new(), &source, &mut modules)?;
    pull_root_reexports(src_dir, &mut modules)?;
    lower_modules(&modules)
}

/// Reads the crate-root `pub` items of a single `lib.rs` string (plus any inline `pub mod { ... }`).
pub fn scan_file(source: &str) -> anyhow::Result<Abi> {
    let file = syn::parse_file(source)?;
    let mut modules = Vec::new();
    collect_inline_modules(Vec::new(), file, &mut modules)?;
    lower_modules(&modules)
}

fn collect_modules(
    base_dir: &Path,
    file_path: &Path,
    module_path: Vec<String>,
    source: &str,
    out: &mut Vec<ParsedModule>,
) -> anyhow::Result<()> {
    let parsed = syn::parse_file(source)
        .map_err(|err| anyhow::anyhow!("{}: {err}", file_path.display()))?;
    let mut submods = Vec::new();
    let mut inline = Vec::new();
    for item in &parsed.items {
        if let Item::Mod(item_mod) = item {
            if !is_pub(&item_mod.vis) {
                continue;
            }
            let name = item_mod.ident.to_string();
            if name == "glue" || name == "sdk" {
                continue;
            }
            if let Some((_, items)) = &item_mod.content {
                let mut child_path = module_path.clone();
                child_path.push(name);
                inline.push((
                    child_path,
                    syn::File {
                        shebang: None,
                        attrs: Vec::new(),
                        items: items.clone(),
                    },
                ));
            } else {
                submods.push(name);
            }
        }
    }
    out.push(ParsedModule {
        path: module_path.clone(),
        file: parsed,
    });
    for (child_path, child_file) in inline {
        collect_inline_modules(child_path, child_file, out)?;
    }
    for name in submods {
        let mut child_path = module_path.clone();
        child_path.push(name.clone());
        let (child_file, child_base) = resolve_mod_file(base_dir, &name)?;
        let child_source = fs::read_to_string(&child_file)?;
        collect_modules(&child_base, &child_file, child_path, &child_source, out)?;
    }
    Ok(())
}

fn collect_inline_modules(
    module_path: Vec<String>,
    file: syn::File,
    out: &mut Vec<ParsedModule>,
) -> anyhow::Result<()> {
    let mut inline = Vec::new();
    for item in &file.items {
        if let Item::Mod(item_mod) = item {
            if !is_pub(&item_mod.vis) {
                continue;
            }
            let name = item_mod.ident.to_string();
            if name == "glue" || name == "sdk" {
                continue;
            }
            match &item_mod.content {
                Some((_, items)) => {
                    let mut child_path = module_path.clone();
                    child_path.push(name);
                    inline.push((
                        child_path,
                        syn::File {
                            shebang: None,
                            attrs: Vec::new(),
                            items: items.clone(),
                        },
                    ));
                }
                None => {
                    anyhow::bail!(
                        "pub mod {name}; requires filesystem context (use scan_crate)"
                    );
                }
            }
        }
    }
    out.push(ParsedModule {
        path: module_path,
        file,
    });
    for (child_path, child_file) in inline {
        collect_inline_modules(child_path, child_file, out)?;
    }
    Ok(())
}

fn resolve_mod_file(base_dir: &Path, name: &str) -> anyhow::Result<(PathBuf, PathBuf)> {
    let direct = base_dir.join(format!("{name}.rs"));
    if direct.exists() {
        return Ok((direct, base_dir.join(name)));
    }
    let nested_dir = base_dir.join(name);
    let nested = nested_dir.join("mod.rs");
    if nested.exists() {
        return Ok((nested, nested_dir));
    }
    anyhow::bail!(
        "pub mod `{name}` has no `{}.rs` or `{}/mod.rs`",
        base_dir.join(name).display(),
        nested_dir.display()
    )
}

fn format_owner(path: &[String]) -> String {
    if path.is_empty() {
        "lib.rs".into()
    } else {
        path.join("::")
    }
}

const RESERVED_BRIDGE_NAMES: &[&str] = &[
    "LogicSdkConfig",
    "LogicHttpHeader",
    "LogicHttpRequest",
    "LogicHttpResponse",
    "LogicTransportError",
    "PlatformHttp",
    "PlatformStorage",
    "PlatformPlugin",
    "SdkError",
    "configure_logic_sdk",
    "configure_logic_plugins",
    "set_logic_auth_token",
    "realtime_handle",
    "realtime_take_events",
];

fn assert_not_reserved(name: &str) -> anyhow::Result<()> {
    if RESERVED_BRIDGE_NAMES.contains(&name) {
        anyhow::bail!(
            "`{name}` is reserved by the geeknative-logic SDK bridge; choose a different name"
        );
    }
    Ok(())
}

fn lower_modules(modules: &[ParsedModule]) -> anyhow::Result<Abi> {
    let mut records = BTreeSet::new();
    let mut object_names = BTreeSet::new();
    let mut enum_names = BTreeSet::new();
    let mut seen_types: BTreeMap<String, String> = BTreeMap::new();
    let mut seen_fns: BTreeMap<String, String> = BTreeMap::new();

    for module in modules {
        let owner = format_owner(&module.path);
        for item in &module.file.items {
            match item {
                Item::Struct(item) if is_pub(&item.vis) => {
                    let name = item.ident.to_string();
                    assert_not_reserved(&name)?;
                    if let Some(prev) = seen_types.insert(name.clone(), owner.clone()) {
                        anyhow::bail!(
                            "duplicate exported type `{name}` in `{prev}` and `{owner}`: every exported type name across public modules must be unique"
                        );
                    }
                    match struct_kind(item)? {
                        StructKind::Record => {
                            records.insert(name);
                        }
                        StructKind::Object => {
                            object_names.insert(name);
                        }
                    }
                }
                Item::Enum(item) if is_pub(&item.vis) => {
                    let name = item.ident.to_string();
                    assert_not_reserved(&name)?;
                    if let Some(prev) = seen_types.insert(name.clone(), owner.clone()) {
                        anyhow::bail!(
                            "duplicate exported type `{name}` in `{prev}` and `{owner}`: every exported type name across public modules must be unique"
                        );
                    }
                    enum_names.insert(name);
                }
                Item::Fn(func) if is_pub(&func.vis) => {
                    let name = func.sig.ident.to_string();
                    assert_not_reserved(&name)?;
                    if let Some(prev) = seen_fns.insert(name.clone(), owner.clone()) {
                        anyhow::bail!(
                            "duplicate exported function `{name}` in `{prev}` and `{owner}`: every exported function name across public modules must be unique"
                        );
                    }
                }
                _ => {}
            }
        }
    }

    let known = Known {
        records: &records,
        enums: &enum_names,
        objects: &object_names,
    };

    let mut functions = Vec::new();
    let mut structs = Vec::new();
    let mut enums = Vec::new();
    let mut methods: BTreeMap<String, Vec<Method>> = BTreeMap::new();
    for module in modules {
        for item in &module.file.items {
            match item {
                Item::Fn(func) if is_pub(&func.vis) => {
                    functions.push(lower_fn(func, &module.path, known)?)
                }
                Item::Struct(item) if is_pub(&item.vis) && records.contains(&item.ident.to_string()) => {
                    structs.push(lower_struct(item, &module.path, known)?)
                }
                Item::Enum(item) if is_pub(&item.vis) => {
                    enums.push(lower_enum(item, &module.path, known)?)
                }
                Item::Impl(item) => lower_impl(item, known, &mut methods)?,
                _ => {}
            }
        }
    }

    let mut objects = Vec::new();
    for name in &object_names {
        let methods = methods.remove(name).unwrap_or_default();
        validate_object(name, &methods)?;
        objects.push(Object { name: name.clone(), methods });
    }

    let mut errors = BTreeSet::new();
    for function in &functions {
        for arg in &function.args {
            collect_errors(&arg.ty, &mut errors);
        }
        if let Some(ret) = &function.ret {
            collect_errors(ret, &mut errors);
        }
    }
    for enm in &mut enums {
        enm.error = errors.contains(&enm.name);
        if enm.error {
            for variant in &enm.variants {
                for field in &variant.fields {
                    if field.name == "message" || field.name == "cause" {
                        anyhow::bail!(
                            "{}::{}: field `{}` collides with Kotlin's `Throwable.{}` on error enums; rename it (for example `reason` or `detail`)",
                            enm.name,
                            variant.name,
                            field.name,
                            field.name
                        );
                    }
                }
            }
        }
    }
    Ok(Abi {
        functions,
        structs,
        enums,
        objects,
    })
}

enum StructKind {
    Record,
    Object,
}

fn struct_kind(item: &syn::ItemStruct) -> anyhow::Result<StructKind> {
    if !item.generics.params.is_empty() {
        anyhow::bail!("{}: generic structs cannot cross the SDK boundary", item.ident);
    }
    let Fields::Named(named) = &item.fields else {
        anyhow::bail!("{}: only structs with named fields can cross the SDK boundary", item.ident);
    };
    let private = named.named.iter().any(|field| !is_pub(&field.vis));
    Ok(if private { StructKind::Object } else { StructKind::Record })
}

fn lower_impl(
    item: &syn::ItemImpl,
    known: Known,
    methods: &mut BTreeMap<String, Vec<Method>>,
) -> anyhow::Result<()> {
    if item.trait_.is_some() {
        return Ok(());
    }
    let SynType::Path(path) = &*item.self_ty else {
        return Ok(());
    };
    let Some(ident) = path.path.get_ident() else {
        anyhow::bail!("a store impl uses a plain type name");
    };
    let name = ident.to_string();
    if known.objects.contains(&name) {
        for impl_item in &item.items {
            let syn::ImplItem::Fn(method) = impl_item else { continue };
            if !is_pub(&method.vis) {
                continue;
            }
            methods.entry(name.clone()).or_default().push(lower_method(method, &name, known)?);
        }
        return Ok(());
    }
    if known.records.contains(&name) {
        let exported = item.items.iter().any(|impl_item| {
            matches!(impl_item, syn::ImplItem::Fn(method) if is_pub(&method.vis))
        });
        if exported {
            anyhow::bail!(
                "{name}: methods are not exported on a record. A store keeps its fields private and exports new, state, and dispatch"
            );
        }
    }
    Ok(())
}

fn validate_object(name: &str, methods: &[Method]) -> anyhow::Result<()> {
    if methods.is_empty() {
        anyhow::bail!("{name}: an exported store needs pub fn new(...) -> Self and its methods");
    }
    let constructors = methods.iter().filter(|method| method.kind == MethodKind::Constructor).count();
    if constructors != 1 {
        anyhow::bail!("{name}: a store exports one pub fn new(...) -> Self");
    }
    let mut names = BTreeSet::new();
    for method in methods {
        if !names.insert(method.name.as_str()) {
            anyhow::bail!("{name}::{}: duplicate method", method.name);
        }
    }
    Ok(())
}

fn lower_method(method: &syn::ImplItemFn, object: &str, known: Known) -> anyhow::Result<Method> {
    if method.sig.asyncness.is_some() {
        anyhow::bail!("{}: async methods cannot cross the SDK boundary", method.sig.ident);
    }
    if !method.sig.generics.params.is_empty() {
        anyhow::bail!("{}: generic methods cannot cross the SDK boundary", method.sig.ident);
    }
    let mut inputs = method.sig.inputs.iter();
    let kind = match inputs.next() {
        Some(syn::FnArg::Receiver(rec)) => {
            if rec.reference.is_none() {
                anyhow::bail!("{}: object methods take &self or &mut self", method.sig.ident);
            }
            if rec.mutability.is_some() { MethodKind::Mut } else { MethodKind::Ref }
        }
        Some(syn::FnArg::Typed(_)) => {
            if method.sig.ident != "new" {
                anyhow::bail!(
                    "{}: associated functions on a store are not exported; the constructor is new",
                    method.sig.ident
                );
            }
            MethodKind::Constructor
        }
        None => {
            if method.sig.ident == "new" {
                MethodKind::Constructor
            } else {
                anyhow::bail!("{}: a store method needs self or arguments", method.sig.ident)
            }
        }
    };
    let typed_inputs: Vec<&syn::FnArg> = if kind == MethodKind::Constructor {
        method.sig.inputs.iter().collect()
    } else {
        method.sig.inputs.iter().skip(1).collect()
    };
    let mut args = Vec::new();
    for input in typed_inputs {
        let syn::FnArg::Typed(pat) = input else {
            anyhow::bail!("{}: only one self is allowed", method.sig.ident);
        };
        let syn::Pat::Ident(name) = &*pat.pat else {
            anyhow::bail!("{}: arguments must be plain names", method.sig.ident);
        };
        let ty = match lower_type(&pat.ty, known) {
            Ok(ty) => ty,
            Err(error) => anyhow::bail!("{}: {error}", method.sig.ident),
        };
        if contains_str(&ty) && !matches!(ty, Type::Str) {
            anyhow::bail!("{}: &str is only supported as a direct argument", method.sig.ident);
        }
        args.push(Arg { name: name.ident.to_string(), ty });
    }
    let returns_self = match &method.sig.output {
        syn::ReturnType::Type(_, ty) => is_self_type(ty, object),
        syn::ReturnType::Default => false,
    };
    if kind == MethodKind::Constructor {
        if !returns_self {
            anyhow::bail!("{}: new returns Self", method.sig.ident);
        }
        return Ok(Method { name: method.sig.ident.to_string(), kind, args, ret: None });
    }
    if returns_self {
        anyhow::bail!("{}: only new returns Self", method.sig.ident);
    }
    let ret = match &method.sig.output {
        syn::ReturnType::Default => None,
        syn::ReturnType::Type(_, ty) => {
            let ty = match lower_type(ty, known) {
                Ok(ty) => ty,
                Err(error) => anyhow::bail!("{}: {error}", method.sig.ident),
            };
            if contains_str(&ty) {
                anyhow::bail!("{}: return &str as String", method.sig.ident);
            }
            Some(ty)
        }
    };
    Ok(Method { name: method.sig.ident.to_string(), kind, args, ret })
}

fn is_self_type(ty: &SynType, object: &str) -> bool {
    match path_name(ty).as_deref() {
        Some("Self") => true,
        Some(name) if name == object => true,
        _ => false,
    }
}

#[derive(Clone, Copy)]
struct Known<'a> {
    records: &'a BTreeSet<String>,
    enums: &'a BTreeSet<String>,
    objects: &'a BTreeSet<String>,
}

fn is_pub(vis: &Visibility) -> bool {
    matches!(vis, Visibility::Public(_))
}

fn is_cfg_test(attrs: &[syn::Attribute]) -> bool {
    attrs.iter().any(|attr| {
        if !attr.path().is_ident("cfg") {
            return false;
        }
        let mut test = false;
        let _ = attr.parse_nested_meta(|meta| {
            if meta.path.is_ident("test") {
                test = true;
            }
            Ok(())
        });
        test
    })
}

/// Splices `pub use` targets onto the crate root so glue calls `crate::Item`.
/// `pub mod` modules are already in `modules` and are not copied again.
fn pull_root_reexports(src_dir: &Path, modules: &mut Vec<ParsedModule>) -> anyhow::Result<()> {
    let Some(root_index) = modules.iter().position(|module| module.path.is_empty()) else {
        return Ok(());
    };
    let root_items = modules[root_index].file.items.clone();

    let mut declared: BTreeMap<String, Vec<Item>> = BTreeMap::new();
    for item in &root_items {
        let Item::Mod(item_mod) = item else {
            continue;
        };
        if is_cfg_test(&item_mod.attrs) {
            continue;
        }
        let name = item_mod.ident.to_string();
        if name == "glue" || name == "sdk" {
            continue;
        }
        let items = match &item_mod.content {
            Some((_, items)) => items.clone(),
            None => module_items(src_dir, modules, &name)?,
        };
        declared.insert(name, items);
    }

    let mut extra = Vec::new();
    let mut used = BTreeSet::new();
    for item in &root_items {
        let Item::Use(use_item) = item else {
            continue;
        };
        if !is_pub(&use_item.vis) || is_cfg_test(&use_item.attrs) {
            continue;
        }
        let mut roots = Vec::new();
        use_roots(&use_item.tree, &mut roots);
        for name in roots {
            if declared.contains_key(&name) {
                continue;
            }
            if let Some(items) = path_dependency_items(src_dir, &name)? {
                declared.insert(name, items);
            }
        }
        let (modules_used, exported) = resolve_use(&use_item.tree, &declared)?;
        used.extend(modules_used);
        extra.extend(exported);
        let mut reexports = Vec::new();
        collect_dep_modules(&use_item.tree, &[], &mut reexports);
        for (dep, module) in reexports {
            let Some(items) = declared.get(&dep) else {
                continue;
            };
            if !is_file_pub_mod(items, &module) {
                continue;
            }
            if modules.iter().any(|parsed| parsed.path == [module.clone()]) {
                continue;
            }
            let Some(dep_src) = path_dependency_src(src_dir, &dep)? else {
                continue;
            };
            let (child_file, child_base) = resolve_mod_file(&dep_src, &module)?;
            let child_source = fs::read_to_string(&child_file)?;
            collect_modules(&child_base, &child_file, vec![module], &child_source, modules)?;
        }
    }
    for module in &used {
        if modules.iter().any(|parsed| parsed.path == [module.clone()]) {
            continue;
        }
        for item in &declared[module] {
            if matches!(item, Item::Impl(_)) {
                extra.push(item.clone());
            }
        }
    }
    modules[root_index].file.items.extend(extra);
    Ok(())
}

fn module_items(
    src_dir: &Path,
    modules: &[ParsedModule],
    name: &str,
) -> anyhow::Result<Vec<Item>> {
    if let Some(existing) = modules.iter().find(|module| module.path == [name.to_string()]) {
        return Ok(existing.file.items.clone());
    }
    let (child_file, _) = resolve_mod_file(src_dir, name)?;
    let child_source = fs::read_to_string(&child_file)?;
    syn::parse_file(&child_source)
        .map_err(|err| anyhow::anyhow!("{}: {err}", child_file.display()))
        .map(|file| file.items)
}

fn resolve_use(
    tree: &syn::UseTree,
    modules: &BTreeMap<String, Vec<Item>>,
) -> anyhow::Result<(BTreeSet<String>, Vec<Item>)> {
    match tree {
        syn::UseTree::Path(path) => {
            let module = path.ident.to_string();
            let Some(items) = modules.get(&module) else {
                anyhow::bail!(
                    "pub use {module} must name a module declared in lib.rs or a path dependency"
                );
            };
            let mut used = BTreeSet::new();
            used.insert(module);
            Ok((used, resolve_in_module(&path.tree, items)?))
        }
        syn::UseTree::Group(group) => {
            let mut used = BTreeSet::new();
            let mut exported = Vec::new();
            for tree in &group.items {
                let (next_used, next) = resolve_use(tree, modules)?;
                used.extend(next_used);
                exported.extend(next);
            }
            Ok((used, exported))
        }
        _ => anyhow::bail!("pub use must re-export a module declared in lib.rs"),
    }
}

fn collect_dep_modules(tree: &syn::UseTree, prefix: &[String], out: &mut Vec<(String, String)>) {
    match tree {
        syn::UseTree::Path(path) => {
            let mut next = prefix.to_vec();
            next.push(path.ident.to_string());
            collect_dep_modules(&path.tree, &next, out);
        }
        syn::UseTree::Name(name) if prefix.len() == 1 => {
            out.push((prefix[0].clone(), name.ident.to_string()));
        }
        syn::UseTree::Group(group) => {
            for tree in &group.items {
                collect_dep_modules(tree, prefix, out);
            }
        }
        _ => {}
    }
}

fn is_file_pub_mod(items: &[Item], name: &str) -> bool {
    items.iter().any(|item| {
        let Item::Mod(item_mod) = item else {
            return false;
        };
        is_pub(&item_mod.vis) && item_mod.ident == name && item_mod.content.is_none()
    })
}

fn use_roots(tree: &syn::UseTree, out: &mut Vec<String>) {
    match tree {
        syn::UseTree::Path(path) => out.push(path.ident.to_string()),
        syn::UseTree::Group(group) => {
            for tree in &group.items {
                use_roots(tree, out);
            }
        }
        _ => {}
    }
}

/// Public items of a path dependency, so `pub use settings::*` exports that crate.
fn path_dependency_src(src_dir: &Path, name: &str) -> anyhow::Result<Option<PathBuf>> {
    let crate_dir = src_dir
        .parent()
        .ok_or_else(|| anyhow::anyhow!("crate src has no parent"))?;
    let cargo = crate_dir.join("Cargo.toml");
    if !cargo.exists() {
        return Ok(None);
    }
    let text = fs::read_to_string(&cargo)?;
    let Some(rel) = dependency_path(&text, name) else {
        return Ok(None);
    };
    Ok(Some(crate_dir.join(rel).join("src")))
}

fn path_dependency_items(src_dir: &Path, name: &str) -> anyhow::Result<Option<Vec<Item>>> {
    let Some(dep_src) = path_dependency_src(src_dir, name)? else {
        return Ok(None);
    };
    let dep_dir = dep_src
        .parent()
        .ok_or_else(|| anyhow::anyhow!("dependency src has no parent"))?;
    let lib = dep_dir.join("src").join("lib.rs");
    if !lib.exists() {
        anyhow::bail!("pub use {name} points at {}, which has no src/lib.rs", dep_dir.display());
    }
    let source = fs::read_to_string(&lib)?;
    let file = syn::parse_file(&source)
        .map_err(|err| anyhow::anyhow!("{}: {err}", lib.display()))?;
    // `pub use` of a module in this crate counts. The bridge still sees the items at the crate root.
    collect_reexported(&dep_src, &file.items)
}

/// Structs, enums, functions, and impls that a `pub use` chain reaches from this module.
fn collect_reexported(module_dir: &Path, items: &[Item]) -> anyhow::Result<Option<Vec<Item>>> {
    let mut out = Vec::new();
    for item in items {
        match item {
            Item::Fn(func) if is_pub(&func.vis) => out.push(item.clone()),
            Item::Struct(item_struct) if is_pub(&item_struct.vis) => out.push(item.clone()),
            Item::Enum(item_enum) if is_pub(&item_enum.vis) => out.push(item.clone()),
            Item::Impl(_) => out.push(item.clone()),
            Item::Use(use_item) if is_pub(&use_item.vis) && !is_cfg_test(&use_item.attrs) => {
                out.extend(expand_use(module_dir, items, &use_item.tree)?);
            }
            _ => {}
        }
    }
    Ok(Some(out))
}

fn expand_use(module_dir: &Path, items: &[Item], tree: &syn::UseTree) -> anyhow::Result<Vec<Item>> {
    match tree {
        syn::UseTree::Path(path) => {
            let name = path.ident.to_string();
            let (file, child_dir) = resolve_mod_file(module_dir, &name)?;
            let source = fs::read_to_string(&file)?;
            let parsed = syn::parse_file(&source)
                .map_err(|err| anyhow::anyhow!("{}: {err}", file.display()))?;
            expand_use(&child_dir, &parsed.items, &path.tree)
        }
        syn::UseTree::Group(group) => {
            let mut exported = Vec::new();
            for tree in &group.items {
                exported.extend(expand_use(module_dir, items, tree)?);
            }
            Ok(exported)
        }
        syn::UseTree::Name(name) => {
            let name = name.ident.to_string();
            let mut exported = vec![take_pub_item(items, &name)?];
            exported.extend(impls_for(items, &name));
            Ok(exported)
        }
        syn::UseTree::Rename(rename) => {
            anyhow::bail!("{}: renamed re-exports cannot cross the SDK boundary", rename.rename)
        }
        syn::UseTree::Glob(_) => {
            let mut exported = Vec::new();
            for item in items {
                match item {
                    Item::Fn(func) if is_pub(&func.vis) => exported.push(item.clone()),
                    Item::Struct(item_struct) if is_pub(&item_struct.vis) => exported.push(item.clone()),
                    Item::Enum(item_enum) if is_pub(&item_enum.vis) => exported.push(item.clone()),
                    Item::Impl(_) => exported.push(item.clone()),
                    Item::Use(use_item) if is_pub(&use_item.vis) && !is_cfg_test(&use_item.attrs) => {
                        exported.extend(expand_use(module_dir, items, &use_item.tree)?);
                    }
                    _ => {}
                }
            }
            Ok(exported)
        }
    }
}

fn dependency_path(manifest: &str, name: &str) -> Option<String> {
    let deps = manifest.split("[dependencies]").nth(1)?;
    let body = deps.split("\n[").next().unwrap_or(deps);
    for line in body.lines() {
        let line = line.trim();
        let Some(rest) = line.strip_prefix(name) else {
            continue;
        };
        let rest = rest.trim_start();
        if !rest.starts_with('=') {
            continue;
        }
        let rest = rest.trim_start_matches('=').trim_start();
        let after_path = rest.split("path").nth(1)?;
        let after_eq = after_path.trim_start().trim_start_matches('=').trim_start();
        let quote = after_eq.chars().next()?;
        if quote != '"' && quote != '\'' {
            continue;
        }
        return after_eq[1..].split(quote).next().map(str::to_string);
    }
    None
}

fn resolve_in_module(tree: &syn::UseTree, items: &[Item]) -> anyhow::Result<Vec<Item>> {
    match tree {
        syn::UseTree::Glob(_) => Ok(public_items(items)),
        syn::UseTree::Name(name) => {
            let module = name.ident.to_string();
            if is_file_pub_mod(items, &module) {
                return Ok(vec![]);
            }
            Ok(vec![take_pub_item(items, &module)?])
        }
        syn::UseTree::Rename(rename) => {
            anyhow::bail!(
                "{}: renamed re-exports cannot cross the SDK boundary",
                rename.rename
            );
        }
        syn::UseTree::Group(group) => {
            let mut exported = Vec::new();
            for tree in &group.items {
                exported.extend(resolve_in_module(tree, items)?);
            }
            Ok(exported)
        }
        syn::UseTree::Path(path) => {
            anyhow::bail!(
                "{}: nested modules cannot cross the SDK boundary",
                path.ident
            );
        }
    }
}

fn public_items(items: &[Item]) -> Vec<Item> {
    items
        .iter()
        .filter(|item| exported_name(item).is_some())
        .cloned()
        .collect()
}

fn impls_for(items: &[Item], name: &str) -> Vec<Item> {
    items
        .iter()
        .filter(|item| {
            let Item::Impl(item_impl) = item else {
                return false;
            };
            let syn::Type::Path(path) = &*item_impl.self_ty else {
                return false;
            };
            path.path.segments.last().is_some_and(|segment| segment.ident == name)
        })
        .cloned()
        .collect()
}

fn take_pub_item(items: &[Item], name: &str) -> anyhow::Result<Item> {
    let mut private = false;
    for item in items {
        let Some(found) = item_name(item) else {
            continue;
        };
        if found != name {
            continue;
        }
        if exported_name(item).is_some() {
            return Ok(item.clone());
        }
        private = true;
    }
    if private {
        anyhow::bail!("{name}: a re-exported item must be pub");
    }
    anyhow::bail!("{name}: not found in the module");
}

fn exported_name(item: &Item) -> Option<String> {
    match item {
        Item::Fn(func) if is_pub(&func.vis) => Some(func.sig.ident.to_string()),
        Item::Struct(item) if is_pub(&item.vis) => Some(item.ident.to_string()),
        Item::Enum(item) if is_pub(&item.vis) => Some(item.ident.to_string()),
        _ => None,
    }
}

fn item_name(item: &Item) -> Option<String> {
    match item {
        Item::Fn(func) => Some(func.sig.ident.to_string()),
        Item::Struct(item) => Some(item.ident.to_string()),
        Item::Enum(item) => Some(item.ident.to_string()),
        _ => None,
    }
}

fn lower_fn(func: &syn::ItemFn, module_path: &[String], known: Known) -> anyhow::Result<Function> {
    let is_async = func.sig.asyncness.is_some();
    if !func.sig.generics.params.is_empty() {
        anyhow::bail!(
            "{}: generic functions cannot cross the SDK boundary",
            func.sig.ident
        );
    }
    let mut args = Vec::new();
    for input in &func.sig.inputs {
        let syn::FnArg::Typed(pat) = input else {
            anyhow::bail!(
                "{}: methods are not exported, only free functions",
                func.sig.ident
            );
        };
        let syn::Pat::Ident(name) = &*pat.pat else {
            anyhow::bail!("{}: arguments must be plain names", func.sig.ident);
        };
        let ty = match lower_type(&pat.ty, known) {
            Ok(ty) => ty,
            Err(error) => anyhow::bail!("{}: {error}", func.sig.ident),
        };
        if contains_str(&ty) && !matches!(ty, Type::Str) {
            anyhow::bail!(
                "{}: &str is only supported as a direct argument",
                func.sig.ident
            );
        }
        args.push(Arg {
            name: name.ident.to_string(),
            ty,
        });
    }
    let ret = match &func.sig.output {
        syn::ReturnType::Default => None,
        syn::ReturnType::Type(_, ty) => {
            let ty = match lower_type(ty, known) {
                Ok(ty) => ty,
                Err(error) => anyhow::bail!("{}: {error}", func.sig.ident),
            };
            if contains_str(&ty) {
                anyhow::bail!("{}: return &str as String", func.sig.ident);
            }
            Some(ty)
        }
    };
    Ok(Function {
        name: func.sig.ident.to_string(),
        module_path: module_path.to_vec(),
        is_async,
        args,
        ret,
    })
}

fn lower_struct(
    item: &syn::ItemStruct,
    module_path: &[String],
    known: Known,
) -> anyhow::Result<Struct> {
    if !item.generics.params.is_empty() {
        anyhow::bail!(
            "{}: generic structs cannot cross the SDK boundary",
            item.ident
        );
    }
    let Fields::Named(named) = &item.fields else {
        anyhow::bail!(
            "{}: only structs with named fields can cross the SDK boundary",
            item.ident
        );
    };
    let mut fields = Vec::new();
    for field in &named.named {
        if !is_pub(&field.vis) {
            anyhow::bail!("{}: every exported field must be pub", item.ident);
        }
        fields.push(Field {
            name: field.ident.as_ref().unwrap().to_string(),
            ty: lower_type(&field.ty, known)?,
        });
    }
    Ok(Struct {
        name: item.ident.to_string(),
        module_path: module_path.to_vec(),
        fields,
    })
}

fn lower_enum(item: &syn::ItemEnum, module_path: &[String], known: Known) -> anyhow::Result<Enum> {
    if !item.generics.params.is_empty() {
        anyhow::bail!("{}: generic enums cannot cross the SDK boundary", item.ident);
    }
    let mut variants = Vec::new();
    for variant in &item.variants {
        let fields = match &variant.fields {
            Fields::Unit => Vec::new(),
            Fields::Named(named) => {
                let mut fields = Vec::new();
                for field in &named.named {
                    fields.push(Field {
                        name: field.ident.as_ref().unwrap().to_string(),
                        ty: lower_type(&field.ty, known)?,
                    });
                }
                fields
            }
            Fields::Unnamed(_) => {
                anyhow::bail!(
                    "{}::{}: tuple variants cannot cross the SDK boundary",
                    item.ident,
                    variant.ident
                );
            }
        };
        variants.push(Variant {
            name: variant.ident.to_string(),
            fields,
        });
    }
    Ok(Enum {
        name: item.ident.to_string(),
        module_path: module_path.to_vec(),
        variants,
        error: false,
    })
}

fn lower_type(ty: &SynType, known: Known) -> anyhow::Result<Type> {
    match ty {
        SynType::Reference(refer) => {
            if refer.mutability.is_some() {
                anyhow::bail!(
                    "mutable references cannot cross the SDK boundary ({})",
                    quote_type(ty)
                );
            }
            if path_name(&refer.elem).as_deref() == Some("str") {
                return Ok(Type::Str);
            }
            anyhow::bail!("only &str is supported, not {}", quote_type(ty));
        }
        SynType::Path(path) => lower_path(path, known),
        SynType::Tuple(tuple) if tuple.elems.is_empty() => Ok(Type::Unit),
        other => anyhow::bail!("{} cannot cross the SDK boundary", quote_type(other)),
    }
}

fn lower_path(path: &syn::TypePath, known: Known) -> anyhow::Result<Type> {
    if path.qself.is_some() {
        anyhow::bail!("qualified types cannot cross the SDK boundary");
    }
    let segment = path.path.segments.last().unwrap();
    let name = segment.ident.to_string();
    let args: Vec<&SynType> = match &segment.arguments {
        syn::PathArguments::None => Vec::new(),
        syn::PathArguments::AngleBracketed(args) => args
            .args
            .iter()
            .filter_map(|arg| match arg {
                syn::GenericArgument::Type(ty) => Some(ty),
                _ => None,
            })
            .collect(),
        syn::PathArguments::Parenthesized(_) => {
            anyhow::bail!("function pointers cannot cross the SDK boundary")
        }
    };
    match (name.as_str(), args.as_slice()) {
        ("bool", []) => Ok(Type::Bool),
        ("i32", []) => Ok(Type::I32),
        ("i64", []) => Ok(Type::I64),
        ("f64", []) => Ok(Type::F64),
        ("String", []) => Ok(Type::String),
        ("str", []) => anyhow::bail!("use &str or String, not a bare str"),
        ("Option", [inner]) => Ok(Type::Option {
            inner: Box::new(lower_type(inner, known)?),
        }),
        ("Vec", [inner]) => Ok(Type::Vec {
            inner: Box::new(lower_type(inner, known)?),
        }),
        ("Result", [ok, err]) => {
            let err_name = path_name(err).ok_or_else(|| {
                anyhow::anyhow!("Result errors must be a pub enum in logic/src/ or SdkError")
            })?;
            if err_name != "SdkError" && !known.enums.contains(&err_name) {
                anyhow::bail!("Result error `{err_name}` must be a pub enum in logic/src/ or crate::sdk::SdkError");
            }
            Ok(Type::Result {
                ok: Box::new(lower_type(ok, known)?),
                err: err_name,
            })
        }
        ("HashMap" | "BTreeMap" | "HashSet", _) => {
            anyhow::bail!("{name} cannot cross the SDK boundary")
        }
        ("SdkError", []) => Ok(Type::Enum {
            name: "SdkError".to_string(),
        }),
        (other, []) if args.is_empty() && known.records.contains(&name) => Ok(Type::Record {
            name: other.to_string(),
        }),
        (other, []) if args.is_empty() && known.enums.contains(&name) => Ok(Type::Enum {
            name: other.to_string(),
        }),
        (other, _) => anyhow::bail!("{other} cannot cross the SDK boundary"),
    }
}

fn contains_str(ty: &Type) -> bool {
    match ty {
        Type::Str => true,
        Type::Option { inner } | Type::Vec { inner } => contains_str(inner),
        Type::Result { ok, .. } => contains_str(ok),
        _ => false,
    }
}

fn collect_errors(ty: &Type, errors: &mut BTreeSet<String>) {
    match ty {
        Type::Option { inner } | Type::Vec { inner } => collect_errors(inner, errors),
        Type::Result { ok, err } => {
            errors.insert(err.clone());
            collect_errors(ok, errors);
        }
        _ => {}
    }
}

fn path_name(ty: &SynType) -> Option<String> {
    let SynType::Path(path) = ty else {
        return None;
    };
    path.path
        .segments
        .last()
        .map(|segment| segment.ident.to_string())
}

fn quote_type(_ty: &SynType) -> String {
    "this type".into()
}
