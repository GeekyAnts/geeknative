// @ts-check
import net from 'node:net'
import { readFileSync } from 'node:fs'

export const DEV_ERROR_PORT = 47321
const TRACE_LIMIT = 80

/**
 * A simulator or logcat line that belongs in the `make run` terminal.
 * @param {string} line
 */
export function isLogicLogLine(line) {
  return line.includes('logic:') || line.includes('build:') || line.includes('FATAL EXCEPTION') || line.includes('AndroidRuntime')
}

/**
 * A following line of a multi-line logic or build report.
 * Logcat prefixes the tag, so the body is what follows `tag(pid):`.
 * @param {string} line
 */
export function isReportContinuation(line) {
  const body = line.replace(/^[A-Z]\/[^(]+\(\s*\d+\): /, '')
  return body.startsWith('  ')
}

/** Keeps a report's continuation lines across separate log writes. */
export function createReportFilter() {
  let inReport = false
  return (/** @type {string} */ line) => {
    if (isLogicLogLine(line)) {
      inReport = true
      return true
    }
    if (inReport && isReportContinuation(line)) return true
    inReport = false
    return false
  }
}

/**
 * @param {{ kind?: string, message: string, location?: { file: string, line: number, column?: number }, at?: string, trace?: string }} report
 */
export function formatDevReport(report) {
  const prefix = report.kind === 'build' ? 'build' : 'logic'
  let out = `${prefix}: ${report.message}`
  if (report.location?.file) {
    const column = report.location.column ?? 1
    out += `\n  at ${report.location.file}:${report.location.line}:${column}`
  }
  if (report.at) out += `\n  in ${report.at}`
  if (report.trace) {
    out += '\n  trace:'
    for (const line of String(report.trace).split('\n')) out += `\n    ${line}`
  }
  return out
}

/**
 * The first diagnostic in a cargo, xcodebuild, or Kotlin/Gradle log.
 * @param {string} logText
 */
export function parseBuildDiagnostic(logText) {
  const lines = String(logText).split(/\r?\n/)
  const excerpt = (/** @type {number} */ start) => lines.slice(start, start + TRACE_LIMIT).join('\n')
  const cargo = lines.findIndex((line) => /^error(\[E\d+\])?: /.test(line))
  if (cargo !== -1) {
    const message = lines[cargo].replace(/^error(\[E\d+\])?: /, '')
    /** @type {{ file: string, line: number, column: number } | undefined} */
    let location
    for (let i = cargo; i < Math.min(lines.length, cargo + 12); i++) {
      const match = lines[i].match(/^ *--> ([^:\s]+):(\d+):(\d+)/)
      if (match) {
        location = { file: match[1], line: Number(match[2]), column: Number(match[3]) }
        break
      }
    }
    return { kind: 'build', message, location, trace: excerpt(cargo) }
  }
  const xcode = lines.findIndex((line) => /:\d+:\d+: error: /.test(line))
  if (xcode !== -1) {
    const match = lines[xcode].match(/^(.+):(\d+):(\d+): error: (.*)$/)
    if (match) {
      return {
        kind: 'build',
        message: match[4],
        location: { file: match[1], line: Number(match[2]), column: Number(match[3]) },
        trace: excerpt(xcode),
      }
    }
  }
  const kotlin = lines.findIndex((line) => line.startsWith('e: '))
  if (kotlin !== -1) {
    const paren = lines[kotlin].match(/^e: (.+?): \((\d+), (\d+)\): (.*)$/)
    const plain = lines[kotlin].match(/^e: (.+?):(\d+):(\d+)[: ]+(.*)$/)
    const match = paren || plain
    if (match) {
      return {
        kind: 'build',
        message: match[4],
        location: { file: match[1], line: Number(match[2]), column: Number(match[3]) },
        trace: excerpt(kotlin),
      }
    }
  }
  const start = Math.max(0, lines.length - TRACE_LIMIT)
  return { kind: 'build', message: 'build failed', trace: lines.slice(start).join('\n') }
}

/**
 * Prints a report and, when a debug app is listening, sends it to the overlay.
 * A missing listener is ignored. A cold build has no app, so the terminal is the only copy.
 * @param {{ kind?: string, message: string, location?: { file: string, line: number, column?: number }, at?: string, trace?: string }} report
 */
export function pushDevReport(report) {
  const readable = formatDevReport(report)
  process.stdout.write(`${readable}\n`)
  const payload = JSON.stringify(report)
  return new Promise((resolve) => {
    let settled = false
    const finish = (sent) => {
      if (settled) return
      settled = true
      resolve(sent)
    }
    const socket = net.connect({ host: '127.0.0.1', port: DEV_ERROR_PORT })
    const timer = setTimeout(() => {
      socket.destroy()
      finish(false)
    }, 300)
    socket.on('connect', () => {
      socket.end(payload)
    })
    socket.on('error', () => {
      clearTimeout(timer)
      finish(false)
    })
    socket.on('close', () => {
      clearTimeout(timer)
      finish(true)
    })
  })
}

/**
 * @param {string} logFile
 */
export async function reportBuildFailure(logFile) {
  let text = ''
  try {
    text = readFileSync(logFile, 'utf8')
  } catch {
    text = ''
  }
  await pushDevReport(parseBuildDiagnostic(text))
}
