// @ts-check
// Entry point for the API import. The work lives in ./api/:
//   names.js     task file names (`stories.json` → `stories`)
//   load.js      read an OpenAPI 3.1 document, or merge a directory of task files
//   validate.js  check the OpenAPI subset and build the contract model
//   rust.js      client, endpoints, dto, and error under the services api module
// `import-api` reads the document here and writes core/crates/services/src/api. The app crate re-exports that module.
import { LOGIC_SERVICES } from '../logic/layout.js'
import { rustApiMod, rustClient, rustDto, rustEndpoints, rustError, rustIdent, rustMods } from './api/rust.js'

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
  const modelTasks = [...new Set(api.models.map((model) => model.task))].sort()
  const operationTasks = [...new Set(api.operations.map((op) => op.task))].sort()
  /** @type {{ path: string, content: string | Buffer, local?: boolean }[]} */
  const files = [
    { path: `${LOGIC_SERVICES}/src/api/mod.rs`, content: rustApiMod() },
    { path: `${LOGIC_SERVICES}/src/api/client.rs`, content: rustClient() },
    { path: `${LOGIC_SERVICES}/src/api/error.rs`, content: rustError() },
    { path: `${LOGIC_SERVICES}/src/api/dto/mod.rs`, content: rustMods(modelTasks) },
    {
      path: `${LOGIC_SERVICES}/src/api/endpoints/mod.rs`,
      content: rustMods(includeClient ? operationTasks : []),
    },
  ]
  for (const task of modelTasks) {
    files.push({
      path: `${LOGIC_SERVICES}/src/api/dto/${rustIdent(task)}.rs`,
      content: rustDto(
        { task, models: api.models.filter((model) => model.task === task), operations: [] },
        api.models,
      ),
    })
  }
  if (includeClient) {
    for (const task of operationTasks) {
      files.push({
        path: `${LOGIC_SERVICES}/src/api/endpoints/${rustIdent(task)}.rs`,
        content: rustEndpoints(
          {
            task,
            models: [],
            operations: api.operations.filter((op) => op.task === task),
          },
          api.models,
        ),
      })
    }
  }
  return files
}
