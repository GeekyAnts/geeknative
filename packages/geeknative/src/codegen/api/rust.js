// @ts-check
const NOTE = 'Imported from an OpenAPI document by geeknative import-api. Edit this Rust, or run import-api again to replace the file.'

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
 * @param {ApiContract & { task: string }} slice
 * @param {ApiModel[]} allModels
 * @param {boolean} includeClient
 */
export function rustTask(slice, allModels, includeClient) {
  const local = new Set(slice.models.map((model) => model.name))
  /** @type {Map<string, Set<string>>} */
  const imports = new Map()
  /** @param {ApiType | null | undefined} type */
  const walk = (type) => {
    if (!type) return
    if (type.kind === 'array') walk(type.items)
    if (type.kind === 'ref' && !local.has(type.name)) {
      const owner = allModels.find((model) => model.name === type.name)?.task
      if (!owner || owner === slice.task) return
      const names = imports.get(owner) ?? new Set()
      names.add(type.name)
      imports.set(owner, names)
    }
  }
  for (const model of slice.models) for (const field of model.fields) walk(field.type)
  for (const op of slice.operations) {
    walk(op.response)
    walk(op.requestBody)
    for (const param of [...op.pathParams, ...op.queryParams]) walk(param.type)
  }
  const useLines = [...imports.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([task, names]) => {
      const list = [...names].sort()
      const imported = list.length === 1 ? list[0] : `{${list.join(', ')}}`
      return `use super::${rustIdent(task)}::${imported};`
    })
    .join('\n')

  const models = slice.models
    .map((model) => {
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
    })
    .join('\n\n')

  const functions = includeClient
    ? slice.operations
        .map((op) => rustFn(op))
        .filter(Boolean)
        .join('\n\n')
    : ''

  return `// ${NOTE}
use serde::{Deserialize, Serialize};
${useLines ? `${useLines}\n` : ''}
${models}${functions ? `\n\n${functions}\n\n${WIRE}\n` : '\n'}`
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
  const chain = [`crate::sdk::http::${op.method.toLowerCase()}(${JSON.stringify(op.path)})`]
  for (const param of op.pathParams) {
    const enumName = `${pascal(op.id)}${pascal(param.name)}`
    enums.push(enumDecl(param.type, enumName))
    const ident = rustIdent(param.name)
    args.push(`${ident}: ${rustType(param.type, enumName)}`)
    chain.push(`        .path_param(${JSON.stringify(param.name)}, wire(&${ident}))`)
  }
  for (const param of op.queryParams) {
    const enumName = `${pascal(op.id)}${pascal(param.name)}`
    enums.push(enumDecl(param.type, enumName))
    const ident = rustIdent(param.name)
    const ty = rustType(param.type, enumName)
    args.push(`${ident}: ${param.required ? ty : `Option<${ty}>`}`)
    chain.push(
      param.required
        ? `        .query(${JSON.stringify(param.name)}, wire(&${ident}))`
        : `        .query_opt(${JSON.stringify(param.name)}, ${ident}.as_ref().map(|value| wire(value)))`,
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
pub async fn ${fnName}(${args.join(', ')}) -> Result<${response}, crate::sdk::SdkError> {
    ${chain.join('\n')}
        .await
}`
}

const WIRE = `fn wire(value: &impl serde::Serialize) -> String {
    match serde_json::to_value(value).unwrap_or(serde_json::Value::Null) {
        serde_json::Value::String(text) => text,
        other => other.to_string(),
    }
}`

/** @param {string[]} tasks */
export function rustMod(tasks) {
  const lines = [...tasks].sort().map((task) => `pub mod ${rustIdent(task)};`)
  return `// ${NOTE}
${lines.join('\n')}
`
}
