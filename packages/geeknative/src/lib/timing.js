// @ts-check

/**
 * @typedef {{ name: string, ms: number }} Phase
 * @typedef {{
 *   phases: Phase[],
 *   time: <T>(name: string, fn: () => T) => T,
 * }} PhaseTimer
 */

/**
 * Records how long each named step takes. `now` is injectable so tests can use a fake clock.
 * @param {() => number} [now]
 * @returns {PhaseTimer}
 */
export function createPhaseTimer(now = Date.now) {
  /** @type {Phase[]} */
  const phases = []
  return {
    phases,
    time(name, fn) {
      const start = now()
      try {
        return fn()
      } finally {
        phases.push({ name, ms: Math.max(0, now() - start) })
      }
    },
  }
}

/**
 * Runs `fn` inside `timer` when one was passed. Callers that have no timer just run `fn`.
 * @template T
 * @param {PhaseTimer | undefined} timer
 * @param {string} name
 * @param {() => T} fn
 * @returns {T}
 */
export function timePhase(timer, name, fn) {
  return timer ? timer.time(name, fn) : fn()
}

/** @param {number} ms */
export function formatDuration(ms) {
  const rounded = Math.max(0, Math.round(ms))
  if (rounded < 1000) return `${rounded}ms`
  const seconds = rounded / 1000
  if (seconds < 10) {
    const text = (Math.round(seconds * 10) / 10).toFixed(1)
    return `${text.endsWith('.0') ? text.slice(0, -2) : text}s`
  }
  return `${Math.round(seconds)}s`
}

/** One line: `prepare 400ms, host 2.5s, total 2.9s`. @param {Phase[]} phases */
export function formatPhases(phases) {
  if (!phases.length) return ''
  const total = phases.reduce((sum, phase) => sum + phase.ms, 0)
  return [...phases.map((phase) => `${phase.name} ${formatDuration(phase.ms)}`), `total ${formatDuration(total)}`].join(', ')
}
