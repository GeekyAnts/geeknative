use serde::{Deserialize, Serialize};

/// The public API `gen` can lower onto Kotlin, Swift, and JavaScript.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Abi {
    pub functions: Vec<Function>,
    pub structs: Vec<Struct>,
    pub enums: Vec<Enum>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Function {
    pub name: String,
    #[serde(default)]
    pub module_path: Vec<String>,
    #[serde(default)]
    pub is_async: bool,
    pub args: Vec<Arg>,
    pub ret: Option<Type>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Arg {
    pub name: String,
    pub ty: Type,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Struct {
    pub name: String,
    #[serde(default)]
    pub module_path: Vec<String>,
    pub fields: Vec<Field>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Field {
    pub name: String,
    pub ty: Type,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Enum {
    pub name: String,
    #[serde(default)]
    pub module_path: Vec<String>,
    pub variants: Vec<Variant>,
    /// True when a function uses this enum as `Result`'s error type.
    pub error: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Variant {
    pub name: String,
    pub fields: Vec<Field>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Type {
    Bool,
    I32,
    I64,
    F64,
    String,
    /// `&str` argument. Callers pass an owned string across the boundary.
    Str,
    Option { inner: Box<Type> },
    Vec { inner: Box<Type> },
    Result { ok: Box<Type>, err: String },
    Record { name: String },
    Enum { name: String },
}
