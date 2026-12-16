// @ts-check

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR

/** @param {number} code */
const paint = (code) => /** @param {unknown} text */ (text) =>
  useColor ? `\x1b[${code}m${text}\x1b[0m` : String(text)

export const color = {
  bold: paint(1),
  dim: paint(2),
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  cyan: paint(36),
}

/** A live status line is open on this terminal. The next real log line has to finish it first. */
let statusOpen = false

function endStatus() {
  if (!statusOpen) return
  process.stdout.write('\n')
  statusOpen = false
}

/** @param {string} message */
function writeStatus(message) {
  const text = `             ${message}`
  // A pipe or NO_COLOR keeps every tick, so CI logs stay readable. A terminal rewrites one line.
  if (!process.stdout.isTTY || process.env.NO_COLOR) {
    endStatus()
    console.log(text)
    return
  }
  process.stdout.write(`\r\x1b[2K${text}`)
  statusOpen = true
}

/** @param {string} mark @param {string} label @param {string} message */
const line = (mark, label, message) => {
  endStatus()
  console.log(`${mark} ${label.padEnd(10)} ${message}`)
}

export const log = {
  /** @param {string} message */
  info: (message) => {
    endStatus()
    console.log(message)
  },
  /** @param {string} label @param {string} message */
  step: (label, message) => line(color.cyan('▸'), label, message),
  /** @param {string} label @param {string} message */
  ok: (label, message) => line(color.green('✔'), label, message),
  /** @param {string} label @param {string} message */
  warn: (label, message) => line(color.yellow('!'), label, message),
  /** @param {string} label @param {string} message */
  fail: (label, message) => line(color.red('✖'), label, message),
  /** @param {string} message */
  detail: (message) => {
    endStatus()
    console.log(`             ${message}`)
  },
  /** Rewrites one line on a terminal. Appends a line otherwise. @param {string} message */
  status: writeStatus,
  /** Finishes an open status line so the next log line starts on its own row. */
  statusEnd: endStatus,
}

/** An expected failure: printed without a stack trace. */
export class CliError extends Error {}
