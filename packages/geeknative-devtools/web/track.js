import { record } from './collector.js'

/**
 * Records one execution. Prefer {@link measure} when the body can be wrapped.
 * @param {string} component
 * @param {{ instanceId?: string, durationMs?: number, reason?: string }} [options]
 */
export function track(component, options = {}) {
  record({
    component,
    instanceId: options.instanceId,
    durationMs: options.durationMs ?? 0,
    reason: options.reason ?? 'unknown',
    platform: 'web',
  })
}

/**
 * Times `content` and records that duration as one UI execution.
 * @template T
 * @param {string} component
 * @param {() => T} content
 * @param {{ instanceId?: string, reason?: string }} [options]
 * @returns {T}
 */
export function measure(component, content, options = {}) {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const value = content()
  const end = typeof performance !== 'undefined' ? performance.now() : Date.now()
  track(component, { ...options, durationMs: end - start, reason: options.reason ?? 'unknown' })
  return value
}
