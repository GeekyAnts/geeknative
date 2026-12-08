// @ts-check
import { cancel, isCancel, select } from '@clack/prompts'
import { CliError } from './log.js'

/** @typedef {import('../codegen/app.js').LogicMode} LogicMode */

/** @type {{ value: LogicMode, label: string }[]} */
const CHOICES = [
  { value: 'native', label: 'Separate on each app' },
  { value: 'shared', label: 'Shared Rust' },
]

/** @returns {never} */
function abort() {
  cancel('Aborted.')
  throw new CliError('Aborted.')
}

/**
 * One question. The cursor starts on separate apps. Cancel throws before a project is created.
 * @returns {Promise<LogicMode>}
 */
export async function promptLogic() {
  const picked = await select({
    message: 'Where should product state live?',
    options: CHOICES,
    initialValue: 'native',
  })
  if (isCancel(picked)) abort()
  return /** @type {LogicMode} */ (picked)
}
