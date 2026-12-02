// @ts-check
// Entry point for the API contract pipeline. The work lives in ./api/:
//   names.js     SOURCE and task naming
//   load.js      read contracts/api/*.json and merge the task files
//   validate.js  check the OpenAPI subset and build the contract model
//   rust.js      one Rust module per task, calling sdk::http
import { rustIdent, rustMod, rustTask } from './api/rust.js'

export { mergeApiSlices, readApi } from './api/load.js'
export { validateApi } from './api/validate.js'

/** @typedef {import('./api/types.js').ApiContract} ApiContract */

/**
 * @param {ApiContract} api
 * @param {{ includeClient?: boolean }} [opts]
 * Models always, in logic/src/api. HTTP functions only when `apiBaseUrl` is in config.
 * `make gen` exports those functions through the shared crate.
 */
export function apiOutputs(api, { includeClient = false } = {}) {
  const tasks = [
    ...new Set([...api.models.map((model) => model.task), ...api.operations.map((op) => op.task)]),
  ].sort()
  /** @type {{ path: string, content: string | Buffer, local?: boolean }[]} */
  const files = [{ path: 'logic/src/api/mod.rs', content: rustMod(tasks) }]
  for (const task of tasks) {
    const slice = {
      task,
      models: api.models.filter((model) => model.task === task),
      operations: api.operations.filter((op) => op.task === task),
    }
    files.push({
      path: `logic/src/api/${rustIdent(task)}.rs`,
      content: rustTask(slice, api.models, includeClient && slice.operations.length > 0),
    })
  }
  return files
}
