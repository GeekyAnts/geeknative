/** In-memory UI execution collector. Recording does not touch React state. */

const HISTORY_LIMIT = 50
const REASONS = new Set(['initial', 'state_update', 'parent_update', 'hot_reload', 'unknown'])

/**
 * @typedef {{
 *   component: string,
 *   instanceId: string,
 *   platform: string,
 *   durationMs: number,
 *   reason: string,
 *   timestamp: number,
 * }} UpdateEvent
 *
 * @typedef {{
 *   updates: number,
 *   totalDurationMs: number,
 *   lastDurationMs: number,
 *   maxDurationMs: number,
 *   lastUpdated: number,
 *   normal: number,
 *   hotReload: number,
 *   unknown: number,
 * }} Bucket
 */

let paused = false
let enabled = defaultEnabled()
/** @type {Map<string, Bucket>} */
const components = new Map()
/** @type {Map<string, Map<string, Bucket>>} */
const instances = new Map()
/** @type {UpdateEvent[]} */
const history = []

function defaultEnabled() {
  try {
    return Boolean(import.meta.env?.DEV ?? true)
  } catch {
    return true
  }
}

function emptyBucket() {
  return {
    updates: 0,
    totalDurationMs: 0,
    lastDurationMs: 0,
    maxDurationMs: 0,
    lastUpdated: 0,
    normal: 0,
    hotReload: 0,
    unknown: 0,
  }
}

/** @param {string} reason */
function bucketReason(reason) {
  if (reason === 'hot_reload') return 'hotReload'
  if (reason === 'unknown') return 'unknown'
  return 'normal'
}

/** @param {Bucket} bucket @param {UpdateEvent} event */
function add(bucket, event) {
  bucket.updates += 1
  bucket.totalDurationMs += event.durationMs
  bucket.lastDurationMs = event.durationMs
  bucket.maxDurationMs = Math.max(bucket.maxDurationMs, event.durationMs)
  bucket.lastUpdated = event.timestamp
  bucket[bucketReason(event.reason)] += 1
}

/** @param {string} component @param {string | undefined} instanceId @param {Bucket} bucket */
function metricsRow(component, instanceId, bucket) {
  return {
    component,
    ...(instanceId ? { instanceId } : {}),
    updates: bucket.updates,
    lastDurationMs: bucket.lastDurationMs,
    averageDurationMs: bucket.updates === 0 ? 0 : bucket.totalDurationMs / bucket.updates,
    maxDurationMs: bucket.maxDurationMs,
    lastUpdated: bucket.lastUpdated,
    normal: bucket.normal,
    hotReload: bucket.hotReload,
    unknown: bucket.unknown,
  }
}

export function isEnabled() {
  return enabled
}

/** @param {boolean} next */
export function setEnabled(next) {
  enabled = Boolean(next)
}

export function isPaused() {
  return paused
}

export function pause() {
  paused = true
}

export function resume() {
  paused = false
}

export function reset() {
  paused = false
  components.clear()
  instances.clear()
  history.length = 0
}

/**
 * @param {{
 *   component: string,
 *   instanceId?: string,
 *   durationMs?: number,
 *   reason?: string,
 *   timestamp?: number,
 *   platform?: string,
 * }} event
 */
export function record(event) {
  if (!enabled || paused) return
  const component = String(event.component ?? '').trim()
  if (!component) return
  const instanceId = String(event.instanceId ?? component).trim() || component
  const reason = REASONS.has(event.reason ?? '') ? event.reason : 'unknown'
  /** @type {UpdateEvent} */
  const recorded = {
    component,
    instanceId,
    platform: event.platform ?? 'web',
    durationMs: Number.isFinite(event.durationMs) ? Number(event.durationMs) : 0,
    reason: reason ?? 'unknown',
    timestamp: event.timestamp ?? Date.now(),
  }
  const componentBucket = components.get(component) ?? emptyBucket()
  add(componentBucket, recorded)
  components.set(component, componentBucket)
  const byInstance = instances.get(component) ?? new Map()
  const instanceBucket = byInstance.get(instanceId) ?? emptyBucket()
  add(instanceBucket, recorded)
  byInstance.set(instanceId, instanceBucket)
  instances.set(component, byInstance)
  history.push(recorded)
  if (history.length > HISTORY_LIMIT) history.shift()
}

export function snapshot() {
  const rows = [...components.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([component, bucket]) => {
      const instanceRows = [...(instances.get(component) ?? new Map()).entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([instanceId, instanceBucket]) => metricsRow(component, instanceId, instanceBucket))
      return { ...metricsRow(component, undefined, bucket), instances: instanceRows }
    })
  return {
    paused,
    totalUpdates: rows.reduce((sum, row) => sum + row.updates, 0),
    components: rows,
    history: history.map((event) => ({ ...event })),
  }
}
