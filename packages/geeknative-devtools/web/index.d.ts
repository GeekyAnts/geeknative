import type { ReactElement } from 'react'

export type UpdateReason = 'initial' | 'state_update' | 'parent_update' | 'hot_reload' | 'unknown'

export type TrackOptions = {
  instanceId?: string
  durationMs?: number
  reason?: UpdateReason
}

export type MeasureOptions = {
  instanceId?: string
  reason?: UpdateReason
}

export type UpdateEvent = {
  component: string
  instanceId: string
  platform: string
  durationMs: number
  reason: string
  timestamp: number
}

export type ComponentMetrics = {
  component: string
  instanceId?: string
  updates: number
  lastDurationMs: number
  averageDurationMs: number
  maxDurationMs: number
  lastUpdated: number
  normal: number
  hotReload: number
  unknown: number
  instances?: ComponentMetrics[]
}

export type Snapshot = {
  paused: boolean
  totalUpdates: number
  components: ComponentMetrics[]
  history: UpdateEvent[]
}

export declare function pause(): void
export declare function reset(): void
export declare function resume(): void
export declare function snapshot(): Snapshot
export declare function record(event: {
  component: string
  instanceId?: string
  durationMs?: number
  reason?: string
  timestamp?: number
  platform?: string
}): void
export declare function setEnabled(next: boolean): void
export declare function classifyReason(explicit?: string, hotReload?: boolean): UpdateReason | string
export declare function noteViteHotUpdate(): void
export declare function resetHotReloadSignal(): void
export declare function watchViteHot(hot?: { on?: (event: string, listener: () => void) => void }): void
export declare function track(component: string, options?: TrackOptions): void
export declare function measure<T>(component: string, content: () => T, options?: MeasureOptions): T
export declare function DebugOverlay(): ReactElement | null
export declare function devtoolsPlugin(method: string, payloadJson: string): Promise<string>
