// @ts-check
import path from 'node:path'

/** Directory of per-task API files (`posts.json`, `common.json` for shared schemas). Validation errors name this path when they have no finer location. */
export const SOURCE = 'contracts/api'

/** `stories.json` → `stories`. A call with no file uses `api`. @param {string} [file] */
export function taskName(file) {
  return file ? path.basename(file, '.json') : 'api'
}

/** @param {string} task */
export function pascalTask(task) {
  return task
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
}

/** @param {string} task */
export const clientName = (task) => `Api${pascalTask(task)}`
