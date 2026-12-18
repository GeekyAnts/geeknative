// @ts-check
export const API_IMPORT_NOTE =
  'Imported from an OpenAPI document by geeknative import-api. Edit this Rust, or run import-api again to replace the file.'

/** @typedef {import('./types.js').ApiType} ApiType */
/** @typedef {import('./types.js').ApiModel} ApiModel */
/** @typedef {import('./types.js').ApiOperation} ApiOperation */
/** @typedef {import('./types.js').ApiContract} ApiContract */

const RUST_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern',
  'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub',
  'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe',
  'use', 'where', 'while',
])

/**
 * @param {string} name
 */
export function rustIdent(name) {
  const snake = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
  const ident = snake || 'value'
  return RUST_KEYWORDS.has(ident) ? `r#${ident}` : ident
}

/**
 * @param {string} value
 * @param {number} index
 */
function enumVariant(value, index) {
  const name = value
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  if (!name || /^[0-9]/.test(name)) return `Value${index}`
  return name
}

/**
 * @param {ApiType} type
 * @param {string} enumName
 */
function rustType(type, enumName) {
  switch (type.kind) {
    case 'string':
      return 'String'
    case 'integer':
      return 'i64'
    case 'number':
      return 'f64'
    case 'boolean':
      return 'bool'
    case 'enum':
      return enumName
    case 'ref':
      return type.name
    case 'array':
      return `Vec<${rustType(type.items, `${enumName}Item`)}>`
    case 'void':
      return '()'
  }
}

/**
 * @param {ApiType} type
 * @param {string} enumName
 */
function enumDecl(type, enumName) {
  if (type.kind === 'array') return enumDecl(type.items, `${enumName}Item`)
  if (type.kind !== 'enum') return ''
  const variants = type.values
    .map((value, index) => `    #[serde(rename = ${JSON.stringify(value)})]\n    ${enumVariant(value, index)},`)
    .join('\n')
  return `#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]\npub enum ${enumName} {\n${variants}\n}\n\n`
}

/**
 * @param {ApiType | null | undefined} type
 * @param {Set<string>} local
 * @param {ApiModel[]} allModels
 * @param {string} task
 * @param {Map<string, Set<string>>} imports
 */
function collectRefs(type, local, allModels, task, imports) {
  if (!type) return
  if (type.kind === 'array') collectRefs(type.items, local, allModels, task, imports)
  if (type.kind !== 'ref' || local.has(type.name)) return
  const owner = allModels.find((model) => model.name === type.name)?.task
  if (!owner || owner === task) return
  const names = imports.get(owner) ?? new Set()
  names.add(type.name)
  imports.set(owner, names)
}

/**
 * @param {Map<string, Set<string>>} imports
 * @param {string} prefix `super` for dto files, `crate::api::dto` for endpoints
 */
function useLines(imports, prefix) {
  return [...imports.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([task, names]) => {
      const list = [...names].sort()
      const imported = list.length === 1 ? list[0] : `{${list.join(', ')}}`
      return `use ${prefix}::${rustIdent(task)}::${imported};`
    })
    .join('\n')
}

/**
 * @param {ApiModel} model
 */
function rustModel(model) {
  const enums = model.fields.map((field) => enumDecl(field.type, `${model.name}${pascal(field.name)}`)).join('')
  const fields = model.fields
    .map((field) => {
      const ty = rustType(field.type, `${model.name}${pascal(field.name)}`)
      const rendered = field.required ? ty : `Option<${ty}>`
      const ident = rustIdent(field.name)
      const rename = ident.replace(/^r#/, '') === field.name ? '' : `    #[serde(rename = ${JSON.stringify(field.name)})]\n`
      const optional = field.required ? '' : `    #[serde(default, skip_serializing_if = "Option::is_none")]\n`
      return `${rename}${optional}    pub ${ident}: ${rendered},`
    })
    .join('\n')
  return `${enums}#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]\npub struct ${model.name} {\n${fields}\n}`
}

/**
 * Request and response types for one resource. No HTTP calls.
 * @param {ApiContract & { task: string }} slice
 * @param {ApiModel[]} allModels
 */
export function rustDto(slice, allModels) {
  const local = new Set(slice.models.map((model) => model.name))
  /** @type {Map<string, Set<string>>} */
  const imports = new Map()
  for (const model of slice.models) {
    for (const field of model.fields) collectRefs(field.type, local, allModels, slice.task, imports)
  }
  const uses = useLines(imports, 'super')
  const models = slice.models.map((model) => rustModel(model)).join('\n\n')
  return `// ${API_IMPORT_NOTE}
use serde::{Deserialize, Serialize};
${uses ? `${uses}\n` : ''}
${models}
`
}

/**
 * Operations for one resource. Types live in `dto`.
 * @param {ApiContract & { task: string }} slice
 * @param {ApiModel[]} allModels
 */
export function rustEndpoints(slice, allModels) {
  /** @type {Map<string, Set<string>>} */
  const imports = new Map()
  for (const op of slice.operations) {
    collectRefs(op.response, new Set(), allModels, '', imports)
    collectRefs(op.requestBody, new Set(), allModels, '', imports)
    for (const param of [...op.pathParams, ...op.queryParams]) collectRefs(param.type, new Set(), allModels, '', imports)
  }
  const uses = useLines(imports, 'crate::api::dto')
  const functions = slice.operations.map((op) => rustFn(op)).filter(Boolean).join('\n\n')
  return `// ${API_IMPORT_NOTE}
${uses ? `${uses}\n` : ''}
${functions}
`
}

/** @param {string} name */
function pascal(name) {
  return rustIdent(name)
    .replace(/^r#/, '')
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

/** @param {ApiOperation} op */
function rustFn(op) {
  const fnName = rustIdent(op.id)
  /** @type {string[]} */
  const args = []
  /** @type {string[]} */
  const enums = []
  /** @type {string[]} */
  const chain = [`crate::api::client::${op.method.toLowerCase()}(${JSON.stringify(op.path)})`]
  for (const param of op.pathParams) {
    const enumName = `${pascal(op.id)}${pascal(param.name)}`
    enums.push(enumDecl(param.type, enumName))
    const ident = rustIdent(param.name)
    args.push(`${ident}: ${rustType(param.type, enumName)}`)
    chain.push(`        .path_param(${JSON.stringify(param.name)}, crate::api::client::wire(&${ident}))`)
  }
  for (const param of op.queryParams) {
    const enumName = `${pascal(op.id)}${pascal(param.name)}`
    enums.push(enumDecl(param.type, enumName))
    const ident = rustIdent(param.name)
    const ty = rustType(param.type, enumName)
    args.push(`${ident}: ${param.required ? ty : `Option<${ty}>`}`)
    chain.push(
      param.required
        ? `        .query(${JSON.stringify(param.name)}, crate::api::client::wire(&${ident}))`
        : `        .query_opt(${JSON.stringify(param.name)}, ${ident}.as_ref().map(|value| crate::api::client::wire(value)))`,
    )
  }
  if (op.requestBody) {
    const enumName = `${pascal(op.id)}Body`
    enums.push(enumDecl(op.requestBody, enumName))
    args.push(`body: ${rustType(op.requestBody, enumName)}`)
    chain.push('        .json(&body)')
  }
  const response = rustType(op.response, `${pascal(op.id)}Response`)
  enums.push(enumDecl(op.response, `${pascal(op.id)}Response`))
  const finish = op.response.kind === 'void' ? '.send_empty()' : `.send_json::<${response}>()`
  chain.push(`        ${finish}`)
  return `${enums.filter(Boolean).join('')}/// \`${op.method.toUpperCase()} ${op.path}\`
pub async fn ${fnName}(${args.join(', ')}) -> Result<${response}, crate::SdkError> {
    ${chain.join('\n')}
        .await
}`
}

/** @param {string[]} names */
export function rustMods(names) {
  const lines = [...names].sort().map((name) => `pub mod ${rustIdent(name)};`)
  return `// ${API_IMPORT_NOTE}
${lines.join('\n')}
`
}

export function rustApiMod() {
  return `// ${API_IMPORT_NOTE}
pub mod client;
pub mod dto;
pub mod endpoints;
pub mod error;
`
}

export function rustClient() {
  return `// ${API_IMPORT_NOTE}
//! Call path for generated endpoints. The base URL and bearer token live on the runtime.

pub use crate::http::{delete, get, patch, post, put};

pub(crate) fn wire(value: &impl serde::Serialize) -> String {
    match serde_json::to_value(value).unwrap_or(serde_json::Value::Null) {
        serde_json::Value::String(text) => text,
        other => other.to_string(),
    }
}
`
}

export function rustError() {
  return `// ${API_IMPORT_NOTE}
//! API failures. Generated functions return [\`crate::SdkError\`] so the bridge stays stable.
//! Rust callers map that into [\`shared::AppError\`] through [\`ApiError\`].

use shared::AppError;

#[derive(Clone, Debug, PartialEq)]
pub enum ApiError {
    NotConfigured { message: String },
    BadUrl { message: String },
    Transport { message: String },
    HttpStatus { status: i32, message: String },
    Json { message: String },
    Storage { message: String },
    Plugin { message: String },
}

impl From<crate::SdkError> for ApiError {
    fn from(error: crate::SdkError) -> Self {
        match error {
            crate::SdkError::NotConfigured { detail } => Self::NotConfigured { message: detail },
            crate::SdkError::BadUrl { url } => Self::BadUrl { message: url },
            crate::SdkError::Transport { reason } => Self::Transport { message: reason },
            crate::SdkError::HttpStatus { status, body } => Self::HttpStatus { status, message: body },
            crate::SdkError::Json { reason } => Self::Json { message: reason },
            crate::SdkError::Storage { reason } => Self::Storage { message: reason },
            crate::SdkError::Plugin { sdk, code, reason } => {
                Self::Plugin { message: format!("{sdk} [{code}]: {reason}") }
            }
        }
    }
}

impl From<ApiError> for AppError {
    fn from(error: ApiError) -> Self {
        AppError::unavailable(error.to_string())
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotConfigured { message }
            | Self::BadUrl { message }
            | Self::Transport { message }
            | Self::HttpStatus { message, .. }
            | Self::Json { message }
            | Self::Storage { message }
            | Self::Plugin { message } => f.write_str(message),
        }
    }
}
`
}
