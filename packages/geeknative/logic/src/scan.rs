use std::collections::{BTreeMap, BTreeSet};

use syn::{Fields, Item, Type as SynType, Visibility};

use crate::abi::{Abi, Arg, Enum, Field, Function, Method, MethodKind, Object, Struct, Type, Variant};

/// Reads the crate-root `pub` items of `lib.rs`.
pub fn scan_file(source: &str) -> anyhow::Result<Abi> {
    let file = syn::parse_file(source)?;
    let mut records = BTreeSet::new();
    let mut object_names = BTreeSet::new();
    let mut enum_names = BTreeSet::new();
    for item in &file.items {
        match item {
            Item::Struct(item) if is_pub(&item.vis) => match struct_kind(item)? {
                StructKind::Record => {
                    records.insert(item.ident.to_string());
                }
                StructKind::Object => {
                    object_names.insert(item.ident.to_string());
                }
            },
            Item::Enum(item) if is_pub(&item.vis) => {
                enum_names.insert(item.ident.to_string());
            }
            _ => {}
        }
    }
    let known = Known { records: &records, enums: &enum_names, objects: &object_names };

    let mut functions = Vec::new();
    let mut structs = Vec::new();
    let mut enums = Vec::new();
    let mut methods: BTreeMap<String, Vec<Method>> = BTreeMap::new();
    for item in &file.items {
        match item {
            Item::Fn(func) if is_pub(&func.vis) => functions.push(lower_fn(func, known)?),
            Item::Struct(item) if is_pub(&item.vis) && records.contains(&item.ident.to_string()) => {
                structs.push(lower_struct(item, known)?);
            }
            Item::Enum(item) if is_pub(&item.vis) => enums.push(lower_enum(item, known)?),
            Item::Impl(item) => lower_impl(item, known, &mut methods)?,
            _ => {}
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
    }
    Ok(Abi { functions, structs, enums, objects })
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
        None => anyhow::bail!("{}: a store method needs self or arguments", method.sig.ident),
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
