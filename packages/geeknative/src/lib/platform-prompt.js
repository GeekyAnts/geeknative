// @ts-check
import { cancel, isCancel, multiselect } from '@clack/prompts'
import { PLATFORM_IDS } from '../codegen/app.js'
import { CliError } from './log.js'

/** @typedef {import('../codegen/app.js').PlatformId} PlatformId */

/** Sentence labels. "web" stays lowercase, as in "iOS, Android and web". @type {Record<PlatformId, string>} */
export const PLATFORM_LABELS = { ios: 'iOS', android: 'Android', web: 'web' }

/** Checkbox labels. @type {Record<PlatformId, string>} */
const PROMPT_LABELS = { ios: 'iOS', android: 'Android', web: 'Web' }

/**
 * "iOS, Android and web", "iOS and web", or "web".
 * @param {readonly PlatformId[]} platforms
 */
export function formatPlatformList(platforms) {
  const names = platforms.map((platform) => PLATFORM_LABELS[platform])
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** @returns {never} */
function abort() {
  cancel('Aborted.')
  throw new CliError('Aborted.')
}

/**
 * Checkbox prompt. All three start selected. Cancel throws before a project is created.
 * @returns {Promise<PlatformId[]>}
 */
export async function promptPlatforms() {
  const picked = await multiselect({
    message: 'Which apps will you maintain?',
    options: PLATFORM_IDS.map((id) => ({ value: id, label: PROMPT_LABELS[id] })),
    initialValues: [...PLATFORM_IDS],
    required: true,
  })
  if (isCancel(picked)) abort()
  const selected = new Set(/** @type {readonly string[]} */ (picked))
  return PLATFORM_IDS.filter((id) => selected.has(id))
}
