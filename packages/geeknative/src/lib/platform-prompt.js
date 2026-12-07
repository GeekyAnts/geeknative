// @ts-check
import { PLATFORM_IDS } from '../codegen/app.js'
import { CliError } from './log.js'

/** @typedef {import('../codegen/app.js').PlatformId} PlatformId */
/** @typedef {{ cursor: number, selected: Set<PlatformId>, done: boolean, empty: boolean }} PromptState */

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

/** All three start selected, with the cursor on iOS. */
export function createPlatformPromptState() {
  return { cursor: 0, selected: new Set(PLATFORM_IDS), done: false, empty: false }
}

/**
 * One keypress in the checkbox prompt. Arrow keys move, space toggles, enter confirms.
 * Enter with nothing selected sets `empty` and stays open.
 * @param {PromptState} state
 * @param {string} key
 * @returns {PromptState}
 */
export function reducePlatformPrompt(state, key) {
  const selected = new Set(state.selected)
  let cursor = state.cursor
  let done = false
  let empty = false
  if (key === '\u001b[A') cursor = (cursor + PLATFORM_IDS.length - 1) % PLATFORM_IDS.length
  else if (key === '\u001b[B') cursor = (cursor + 1) % PLATFORM_IDS.length
  else if (key === ' ') {
    const id = PLATFORM_IDS[cursor]
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
  } else if (key === '\r' || key === '\n') {
    if (selected.size === 0) empty = true
    else done = true
  }
  return { cursor, selected, done, empty }
}

/** Platforms in canonical order. @param {PromptState} state @returns {PlatformId[]} */
export function selectedPlatforms(state) {
  return PLATFORM_IDS.filter((platform) => state.selected.has(platform))
}

/** @param {PromptState} state */
export function renderPlatformPrompt(state) {
  const lines = ['Which apps will you maintain?  (up/down, space toggles, enter confirms)']
  PLATFORM_IDS.forEach((id, index) => {
    const cursor = index === state.cursor ? '>' : ' '
    const mark = state.selected.has(id) ? 'x' : ' '
    lines.push(`${cursor} [${mark}] ${PROMPT_LABELS[id]}`)
  })
  if (state.empty) lines.push('Select at least one app.')
  return lines.join('\n')
}

/**
 * Checkbox prompt. Requires a TTY. Ctrl-C throws before a project is created.
 * @returns {Promise<PlatformId[]>}
 */
export function promptPlatforms() {
  const stdin = process.stdin
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new CliError('The platform prompt needs a terminal. Pass --platforms ios,android,web instead.')
  }
  return new Promise((resolve, reject) => {
    let state = createPlatformPromptState()
    let drawn = 0
    const paint = () => {
      const text = renderPlatformPrompt(state)
      if (drawn) process.stdout.write(`\x1b[${drawn}A\x1b[J`)
      process.stdout.write(`${text}\n`)
      drawn = text.split('\n').length
    }
    /** @param {string} key */
    const finish = (key) => {
      stdin.removeListener('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      if (key === '\u0003') reject(new CliError('Aborted.'))
      else resolve(selectedPlatforms(state))
    }
    /** @param {string} data */
    const onData = (data) => {
      const key = String(data)
      if (key === '\u0003') return finish(key)
      state = reducePlatformPrompt(state, key)
      if (state.done) return finish(key)
      paint()
    }
    stdin.setRawMode(true)
    stdin.setEncoding('utf8')
    stdin.resume()
    stdin.on('data', onData)
    paint()
  })
}
