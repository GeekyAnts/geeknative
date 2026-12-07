// @ts-check
import { CliError } from './log.js'

/** @typedef {import('../codegen/app.js').LogicMode} LogicMode */
/** @typedef {{ cursor: number, done: boolean }} LogicPromptState */

/** Cursor starts on separate apps. Enter confirms. @type {LogicMode[]} */
export const LOGIC_CHOICES = ['native', 'shared']

/** @type {Record<LogicMode, string>} */
const LABELS = { native: 'Separate on each app', shared: 'Shared Rust' }

export function createLogicPromptState() {
  return { cursor: 0, done: false }
}

/**
 * Up and down move. Enter confirms. There is nothing to toggle.
 * @param {LogicPromptState} state
 * @param {string} key
 * @returns {LogicPromptState}
 */
export function reduceLogicPrompt(state, key) {
  let cursor = state.cursor
  let done = false
  if (key === '\u001b[A') cursor = (cursor + LOGIC_CHOICES.length - 1) % LOGIC_CHOICES.length
  else if (key === '\u001b[B') cursor = (cursor + 1) % LOGIC_CHOICES.length
  else if (key === '\r' || key === '\n') done = true
  return { cursor, done }
}

/** @param {LogicPromptState} state @returns {LogicMode} */
export function chosenLogic(state) {
  return LOGIC_CHOICES[state.cursor] ?? 'native'
}

/** @param {LogicPromptState} state */
export function renderLogicPrompt(state) {
  const lines = ['Where should product state live?  (up/down, enter confirms)']
  LOGIC_CHOICES.forEach((id, index) => {
    const cursor = index === state.cursor ? '>' : ' '
    lines.push(`${cursor} ${LABELS[id]}`)
  })
  return lines.join('\n')
}

/**
 * One question. Requires a TTY. Ctrl-C throws before a project is created.
 * @returns {Promise<LogicMode>}
 */
export function promptLogic() {
  const stdin = process.stdin
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new CliError('The logic prompt needs a terminal. Pass --logic native or --logic shared instead.')
  }
  return new Promise((resolve, reject) => {
    let state = createLogicPromptState()
    let drawn = 0
    const paint = () => {
      const text = renderLogicPrompt(state)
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
      else resolve(chosenLogic(state))
    }
    /** @param {string} data */
    const onData = (data) => {
      const key = String(data)
      if (key === '\u0003') return finish(key)
      state = reduceLogicPrompt(state, key)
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
