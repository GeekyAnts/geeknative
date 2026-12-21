// Writes a hand-written HTTP module and apiBaseUrl into a project, then `make gen` must compile it.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ITEMS_RS = `use serde::{Deserialize, Serialize};
use crate::sdk::SdkError;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub created_at: i64,
}

pub async fn get_item(id: String, limit: Option<i64>) -> Result<Item, SdkError> {
    crate::sdk::http::get("/items/{id}")
        .path_param("id", &id)
        .query_opt("limit", limit)
        .send_json()
        .await
}

pub async fn patch_item(id: String, body: Item) -> Result<Item, SdkError> {
    crate::sdk::http::patch("/items/{id}")
        .path_param("id", &id)
        .json(&body)
        .send_json()
        .await
}

pub async fn delete_item(id: String) -> Result<(), SdkError> {
    crate::sdk::http::delete("/items/{id}")
        .path_param("id", &id)
        .send_empty()
        .await
}
`

/** @param {string} root */
export function applyApiFixture(root) {
  const src = path.join(root, 'core', 'crates', 'app', 'src')
  writeFileSync(path.join(src, 'items.rs'), ITEMS_RS)
  const lib = path.join(src, 'lib.rs')
  const source = readFileSync(lib, 'utf8')
  if (!/^\s*pub mod items;/m.test(source)) {
    const next = /^\s*pub mod sdk\s*;/m.test(source)
      ? source.replace(/^(\s*pub mod sdk\s*;)/m, 'pub mod items;\n$1')
      : /^\s*pub mod sdk\s*\{/m.test(source)
        ? source.replace(/^(\s*pub mod sdk\s*\{)/m, 'pub mod items;\n\n$1')
        : `${source.replace(/\s*$/, '')}\n\npub mod items;\n`
    writeFileSync(lib, next)
  }
  rmSync(path.join(root, 'contracts', 'config.json'), { force: true })
  const envPath = path.join(root, '.env')
  const lines = {
    GEEKNATIVE_PUBLIC_API_BASE_URL__development: 'http://127.0.0.1:8080',
    GEEKNATIVE_PUBLIC_API_BASE_URL__staging: 'https://staging.example.com',
    GEEKNATIVE_PUBLIC_API_BASE_URL__production: 'https://api.example.com',
  }
  let text = existsSync(envPath) ? readFileSync(envPath, 'utf8') : ''
  if (text.length && !text.endsWith('\n')) text += '\n'
  for (const [key, value] of Object.entries(lines)) {
    const pattern = new RegExp(`^${key}=.*$`, 'm')
    text = pattern.test(text) ? text.replace(pattern, `${key}=${value}`) : `${text}${key}=${value}\n`
  }
  writeFileSync(envPath, text)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  applyApiFixture(path.resolve(process.argv[2] ?? '.'))
}
