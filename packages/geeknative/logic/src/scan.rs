use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use syn::{Fields, Item, Type as SynType, Visibility};

use crate::abi::{Abi, Arg, Enum, Field, Function, Struct, Type, Variant};

struct ParsedModule {
    path: Vec<String>,
    file: syn::File,
}

/// Reads `src/lib.rs` and any `pub mod <name>;` submodules inside `src_dir`.
pub fn scan_crate(src_dir: &Path) -> anyhow::Result<Abi> {
    let root_path = src_dir.join("lib.rs");
    let source = fs::read_to_string(&root_path)?;
    let mut modules = Vec::new();
    collect_modules(src_dir, &root_path, Vec::new(), &source, &mut modules)?;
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
    "SdkError",
    "configure_logic_sdk",
    "set_logic_auth_token",
    "realtime_handle",
    "realtime_take_events",
    "location_handle",
    "location_take_events",
    "location_reset",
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
                    records.insert(name);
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
    };

    let mut functions = Vec::new();
    let mut structs = Vec::new();
    let mut enums = Vec::new();
    for module in modules {
        for item in &module.file.items {
            match item {
                Item::Fn(func) if is_pub(&func.vis) => {
                    functions.push(lower_fn(func, &module.path, known)?)
                }
                Item::Struct(item) if is_pub(&item.vis) => {
                    structs.push(lower_struct(item, &module.path, known)?)
                }
                Item::Enum(item) if is_pub(&item.vis) => {
                    enums.push(lower_enum(item, &module.path, known)?)
                }
                _ => {}
            }
        }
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
    })
}

#[derive(Clone, Copy)]
struct Known<'a> {
    records: &'a BTreeSet<String>,
    enums: &'a BTreeSet<String>,
}

fn is_pub(vis: &Visibility) -> bool {
    matches!(vis, Visibility::Public(_))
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
