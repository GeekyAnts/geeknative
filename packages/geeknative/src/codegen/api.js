// @ts-check
// Entry point for the API import. The work lives in ./api/:
//   names.js     task file names (`stories.json` → `stories`)
//   load.js      read an OpenAPI 3.1 document, or merge a directory of task files
//   validate.js  check the OpenAPI subset and build the contract model
//   rust.js      one Rust module per path segment, calling sdk::http
// `import-api` reads the document here and writes core/crates/services/src/api. The app crate re-exports that module.
import { LOGIC_SERVICES } from '../logic/layout.js'
import { rustIdent, rustMod, rustTask } from './api/rust.js'

export { mergeApiSlices, ownersFromDocument, readApi, readDroppedApi } from './api/load.js'
export { validateApi } from './api/validate.js'

/** @typedef {import('./api/types.js').ApiContract} ApiContract */

/**
 * @param {ApiContract} api
 * @param {{ includeClient?: boolean }} [opts]
 * Models and HTTP functions, in the services crate's api module. `import-api` always includes the functions.
 * `make gen` exports whatever public Rust is already in the crate.
 */
export function apiOutputs(api, { includeClient = false } = {}) {
  const tasks = [
    ...new Set([...api.models.map((model) => model.task), ...api.operations.map((op) => op.task)]),
  ].sort()
  /** @type {{ path: string, content: string | Buffer, local?: boolean }[]} */
  const files = [{ path: `${LOGIC_SERVICES}/src/api/mod.rs`, content: rustMod(tasks) }]
  for (const task of tasks) {
    const slice = {
      task,
      models: api.models.filter((model) => model.task === task),
      operations: api.operations.filter((op) => op.task === task),
    }
    files.push({
      path: `${LOGIC_SERVICES}/src/api/${rustIdent(task)}.rs`,
      content: rustTask(slice, api.models, includeClient && slice.operations.length > 0),
    })
  }
  return files
}
