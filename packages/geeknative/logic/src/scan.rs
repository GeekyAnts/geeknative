use std::collections::BTreeSet;

use syn::{Fields, Item, Type as SynType, Visibility};

use crate::abi::{Abi, Arg, Enum, Field, Function, Struct, Type, Variant};

/// Reads the crate-root `pub` items of `lib.rs`.
pub fn scan_file(source: &str) -> anyhow::Result<Abi> {
    let file = syn::parse_file(source)?;
    let mut records = BTreeSet::new();
    let mut enum_names = BTreeSet::new();
    for item in &file.items {
        match item {
            Item::Struct(item) if is_pub(&item.vis) => {
                records.insert(item.ident.to_string());
            }
            Item::Enum(item) if is_pub(&item.vis) => {
                enum_names.insert(item.ident.to_string());
            }
            _ => {}
        }
    }
    let known = Known { records: &records, enums: &enum_names };

    let mut functions = Vec::new();
    let mut structs = Vec::new();
    let mut enums = Vec::new();
    for item in &file.items {
        match item {
            Item::Fn(func) if is_pub(&func.vis) => functions.push(lower_fn(func, known)?),
            Item::Struct(item) if is_pub(&item.vis) => structs.push(lower_struct(item, known)?),
            Item::Enum(item) if is_pub(&item.vis) => enums.push(lower_enum(item, known)?),
            _ => {}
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
    }
    Ok(Abi { functions, structs, enums })
}

#[derive(Clone, Copy)]
struct Known<'a> {
    records: &'a BTreeSet<String>,
    enums: &'a BTreeSet<String>,
}

fn is_pub(vis: &Visibility) -> bool {
    matches!(vis, Visibility::Public(_))
}

fn lower_fn(func: &syn::ItemFn, known: Known) -> anyhow::Result<Function> {
    if func.sig.asyncness.is_some() {
        anyhow::bail!("{}: async functions cannot cross the SDK boundary", func.sig.ident);
    }
    if !func.sig.generics.params.is_empty() {
        anyhow::bail!("{}: generic functions cannot cross the SDK boundary", func.sig.ident);
    }
    let mut args = Vec::new();
    for input in &func.sig.inputs {
        let syn::FnArg::Typed(pat) = input else {
            anyhow::bail!("{}: methods are not exported, only free functions", func.sig.ident);
        };
        let syn::Pat::Ident(name) = &*pat.pat else {
            anyhow::bail!("{}: arguments must be plain names", func.sig.ident);
        };
        let ty = match lower_type(&pat.ty, known) {
            Ok(ty) => ty,
            Err(error) => anyhow::bail!("{}: {error}", func.sig.ident),
        };
        if contains_str(&ty) && !matches!(ty, Type::Str) {
            anyhow::bail!("{}: &str is only supported as a direct argument", func.sig.ident);
        }
        args.push(Arg { name: name.ident.to_string(), ty });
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
    Ok(Function { name: func.sig.ident.to_string(), args, ret })
}

fn lower_struct(item: &syn::ItemStruct, known: Known) -> anyhow::Result<Struct> {
    if !item.generics.params.is_empty() {
        anyhow::bail!("{}: generic structs cannot cross the SDK boundary", item.ident);
    }
    let Fields::Named(named) = &item.fields else {
        anyhow::bail!("{}: only structs with named fields can cross the SDK boundary", item.ident);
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
    Ok(Struct { name: item.ident.to_string(), fields })
}

fn lower_enum(item: &syn::ItemEnum, known: Known) -> anyhow::Result<Enum> {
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
                anyhow::bail!("{}::{}: tuple variants cannot cross the SDK boundary", item.ident, variant.ident);
            }
        };
        variants.push(Variant { name: variant.ident.to_string(), fields });
    }
    Ok(Enum { name: item.ident.to_string(), variants, error: false })
}

fn lower_type(ty: &SynType, known: Known) -> anyhow::Result<Type> {
    match ty {
        SynType::Reference(refer) => {
            if refer.mutability.is_some() {
                anyhow::bail!("mutable references cannot cross the SDK boundary ({})", quote_type(ty));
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
        syn::PathArguments::Parenthesized(_) => anyhow::bail!("function pointers cannot cross the SDK boundary"),
    };
    match (name.as_str(), args.as_slice()) {
        ("bool", []) => Ok(Type::Bool),
        ("i32", []) => Ok(Type::I32),
        ("i64", []) => Ok(Type::I64),
        ("f64", []) => Ok(Type::F64),
        ("String", []) => Ok(Type::String),
        ("str", []) => anyhow::bail!("use &str or String, not a bare str"),
        ("Option", [inner]) => Ok(Type::Option { inner: Box::new(lower_type(inner, known)?) }),
        ("Vec", [inner]) => Ok(Type::Vec { inner: Box::new(lower_type(inner, known)?) }),
        ("Result", [ok, err]) => {
            let err_name = path_name(err).ok_or_else(|| anyhow::anyhow!("Result errors must be an enum defined in lib.rs"))?;
            if !known.enums.contains(&err_name) {
                anyhow::bail!("Result error `{err_name}` must be a pub enum in lib.rs");
            }
            Ok(Type::Result { ok: Box::new(lower_type(ok, known)?), err: err_name })
        }
        ("HashMap" | "BTreeMap" | "HashSet", _) => anyhow::bail!("{name} cannot cross the SDK boundary"),
        (other, []) if path.path.segments.len() == 1 && known.records.contains(&name) => Ok(Type::Record { name: other.to_string() }),
        (other, []) if path.path.segments.len() == 1 && known.enums.contains(&name) => Ok(Type::Enum { name: other.to_string() }),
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
    let SynType::Path(path) = ty else { return None };
    path.path.segments.last().map(|segment| segment.ident.to_string())
}

fn quote_type(_ty: &SynType) -> String {
    "this type".into()
}
