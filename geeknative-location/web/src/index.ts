export const geekNativeLocationVersion = "0.1.0"

export interface GeoLocation {
  latitude: number
  longitude: number
  accuracy: number
  altitude?: number
  altitudeAccuracy?: number
  speed?: number
  heading?: number
  timestamp: number
  source?: string
}

export interface LocationOptions {
  accuracy?: "high" | "balanced" | "low" | "lowest"
  timeoutMs?: number
  maximumAgeMs?: number
  distanceInterval?: number
}

export type LocationErrorCode =
  | "permission_denied"
  | "permission_restricted"
  | "location_services_disabled"
  | "provider_unavailable"
  | "timeout"
  | "location_unavailable"
  | "invalid_configuration"
  | "invalid_location"
  | "request_cancelled"
  | "sdk_disposed"
  | "internal"

export class LocationException extends Error {
  readonly code: LocationErrorCode
  constructor(code: LocationErrorCode, message: string) {
    super(message)
    this.name = "LocationException"
    this.code = code
  }
}

export interface LocationEngine {
  handle(input: string): string
  takeEvents(): string
  reset(): string
  free?(): void
}

export interface BrowserGeolocation {
  getCurrentPosition(
    success: (position: GeolocationPosition) => void,
    error?: (error: GeolocationPositionError) => void,
    options?: PositionOptions,
  ): void
  watchPosition(
    success: (position: GeolocationPosition) => void,
    error?: (error: GeolocationPositionError) => void,
    options?: PositionOptions,
  ): number
  clearWatch(id: number): void
}

type Action = {
  op?: string
  requestId?: string
  sessionId?: string
  generation?: number
  accuracy?: string
  timeoutMs?: number
  maximumAgeMs?: number
  precise?: boolean
}

type EngineEvent = {
  kind?: string
  requestId?: string
  sessionId?: string
  code?: string
  message?: string
  location?: GeoLocation
  status?: string
  canAskAgain?: boolean
}

const terminal = new Set<LocationErrorCode>([
  "permission_denied",
  "permission_restricted",
  "location_services_disabled",
  "provider_unavailable",
  "sdk_disposed",
  "request_cancelled",
])

function positionOptions(action: Action): PositionOptions {
  const high = action.accuracy === "high" || action.precise === true
  return { enableHighAccuracy: high, timeout: action.timeoutMs || 15000, maximumAge: action.maximumAgeMs ?? 0 }
}

function fromPosition(position: GeolocationPosition): GeoLocation {
  const coords = position.coords
  const location: GeoLocation = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: coords.accuracy,
    timestamp: position.timestamp,
    source: "geolocation",
  }
  if (coords.altitude != null) location.altitude = coords.altitude
  if (coords.altitudeAccuracy != null) location.altitudeAccuracy = coords.altitudeAccuracy
  if (coords.speed != null && coords.speed >= 0) location.speed = coords.speed
  if (coords.heading != null && coords.heading >= 0) location.heading = coords.heading
  return location
}

/** Foreground location. Pass a Rust engine from `loadWasmEngine`, or a test double. */
export class GeekNativeLocation {
  private disposed = false
  private depth = 0
  private watchId: number | null = null
  private cached: GeoLocation | null = null
  private readonly onVisibility = () => {
    const hidden = typeof document !== "undefined" && document.visibilityState === "hidden"
    this.cycle(JSON.stringify({ protocol: 1, kind: hidden ? "background" : "foreground" }))
  }
  private listener: ((result: { ok: true; location: GeoLocation } | { ok: false; error: LocationException }) => void) | null = null
  private readonly engine: LocationEngine
  private readonly geolocation: BrowserGeolocation | null

  constructor(engine: LocationEngine, geolocation?: BrowserGeolocation | null) {
    this.engine = engine
    this.geolocation = geolocation === undefined
      ? (typeof navigator !== "undefined" ? navigator.geolocation : null)
      : geolocation
    this.cycle(JSON.stringify({ protocol: 1, kind: "initialize" }))
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onVisibility)
  }

  available(): boolean {
    if (!this.geolocation) return false
    if (typeof window === "undefined") return true
    return window.isSecureContext
  }

  async getCurrentPosition(options: LocationOptions = {}): Promise<GeoLocation> {
    this.ensure()
    const requestId = crypto.randomUUID()
    const facts = await this.deviceFacts()
    return new Promise((resolve, reject) => {
      const done = (event: EngineEvent) => {
        if (event.requestId !== requestId) return false
        if (event.kind === "location" && event.location) {
          resolve(event.location)
          return true
        }
        if (event.kind === "error") {
          reject(new LocationException((event.code as LocationErrorCode) || "internal", event.message || "location failed"))
          return true
        }
        return false
      }
      this.pending.set(requestId, done)
      this.cycle(JSON.stringify({
        protocol: 1,
        kind: "get_current_location",
        requestId,
        ...facts,
        options: { accuracy: options.accuracy ?? "balanced", timeoutMs: options.timeoutMs ?? 15000, maximumAgeMs: options.maximumAgeMs ?? 0 },
      }))
    })
  }

  watchPosition(options: LocationOptions, listener: GeekNativeLocation["listener"]) {
    this.ensure()
    if (this.listener) throw new LocationException("invalid_configuration", "a tracking subscription is already active")
    const sessionId = crypto.randomUUID()
    this.listener = listener
    this.cycle(JSON.stringify({
      protocol: 1,
      kind: "start_tracking",
      sessionId,
      ...this.syncFacts(),
      options: { accuracy: options.accuracy ?? "balanced", distanceInterval: options.distanceInterval ?? 0, timeoutMs: 0 },
    }))
    return { remove: () => this.stop(sessionId) }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.stopWatch()
    this.listener = null
    this.cached = null
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onVisibility)
    this.cycle(JSON.stringify({ protocol: 1, kind: "reset" }))
    this.engine.free?.()
  }

  private pending = new Map<string, (event: EngineEvent) => boolean>()

  private syncFacts(): Record<string, unknown> {
    return { provider: this.available() ? "available" : "unavailable" }
  }

  private async deviceFacts(): Promise<Record<string, unknown>> {
    let permission: { status: string; canAskAgain: boolean; precise: boolean } = { status: "unknown", canAskAgain: true, precise: false }
    const permissions = typeof navigator !== "undefined" ? navigator.permissions : undefined
    if (permissions?.query) {
      try {
        const status = await permissions.query({ name: "geolocation" })
        if (status.state === "granted") permission = { status: "granted", canAskAgain: true, precise: true }
        else if (status.state === "denied") permission = { status: "denied", canAskAgain: false, precise: false }
      } catch {
        permission = { status: "unknown", canAskAgain: true, precise: false }
      }
    }
    return { ...this.syncFacts(), permission }
  }

  private stop(sessionId: string) {
    this.listener = null
    this.stopWatch()
    this.cycle(JSON.stringify({ protocol: 1, kind: "stop_tracking", sessionId }))
  }

  private stopWatch() {
    if (this.watchId != null && this.geolocation) this.geolocation.clearWatch(this.watchId)
    this.watchId = null
  }

  private ensure() {
    if (this.disposed) throw new LocationException("sdk_disposed", "SDK disposed")
  }

  private cycle(input: string) {
    if (this.depth >= 8) return
    this.depth += 1
    try {
      const actions = JSON.parse(this.engine.handle(input)) as Action[]
      const events = JSON.parse(this.engine.takeEvents()) as EngineEvent[]
      this.dispatch(events)
      this.execute(actions)
    } finally {
      this.depth -= 1
    }
  }

  private execute(actions: Action[]) {
    const geo = this.geolocation
    for (const action of actions) {
      if (action.op === "requestPermission") {
        if (!geo || !this.available()) {
          this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "denied", canAskAgain: false, precise: false }))
          continue
        }
        geo.getCurrentPosition(
          (position) => {
            this.cached = fromPosition(position)
            this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "granted", canAskAgain: true, precise: action.precise === true }))
          },
          (error) => this.failPermission(action, error),
          positionOptions(action),
        )
      } else if (action.op === "getCurrentLocation") {
        if (this.cached) {
          const location = this.cached
          this.cached = null
          this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, location }))
          continue
        }
        if (!geo || !this.available()) {
          this.reportProvider("unavailable")
          this.finishCurrent(action, "provider_unavailable", "geolocation is unavailable")
          continue
        }
        geo.getCurrentPosition(
          (position) => {
            this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, location: fromPosition(position) }))
          },
          (error) => this.failCurrent(action, error),
          positionOptions(action),
        )
      } else if (action.op === "startLocationUpdates") {
        if (!geo || !this.available()) return
        this.stopWatch()
        this.watchId = geo.watchPosition(
          (position) => this.cycle(JSON.stringify({ protocol: 1, kind: "location_received", sessionId: action.sessionId, generation: action.generation ?? 0, location: fromPosition(position) })),
          (error) => this.failWatch(action, error),
          positionOptions(action),
        )
      } else if (action.op === "stopLocationUpdates") {
        this.stopWatch()
      }
    }
  }

  private reportProvider(status: string) {
    this.cycle(JSON.stringify({ protocol: 1, kind: "provider_status_changed", status, nowMs: Date.now() }))
  }

  private finishCurrent(action: Action, code: string, message: string) {
    this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, code, message, nowMs: Date.now() }))
  }

  private failPermission(action: Action, error: GeolocationPositionError) {
    if (error.code === 1) {
      this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "denied", canAskAgain: true, precise: false, nowMs: Date.now() }))
      return
    }
    if (error.code === 2) this.reportProvider("unavailable")
    this.finishCurrent(action, error.code === 3 ? "timeout" : "location_unavailable", error.message)
  }

  private failCurrent(action: Action, error: GeolocationPositionError) {
    if (error.code === 2) this.reportProvider("unavailable")
    const code = error.code === 1 ? "permission_denied" : error.code === 3 ? "timeout" : "location_unavailable"
    this.finishCurrent(action, code, error.message)
  }

  private failWatch(action: Action, error: GeolocationPositionError) {
    if (error.code === 2) this.reportProvider("unavailable")
    const code = error.code === 1 ? "permission_denied" : error.code === 3 ? "timeout" : "location_unavailable"
    this.cycle(JSON.stringify({ protocol: 1, kind: "location_failed", sessionId: action.sessionId, generation: action.generation ?? 0, code, message: error.message, nowMs: Date.now() }))
  }

  private dispatch(events: EngineEvent[]) {
    for (const event of events) {
      if (event.requestId && this.pending.get(event.requestId)?.(event)) this.pending.delete(event.requestId)
      if (event.kind === "location" && !event.requestId && event.location) this.listener?.({ ok: true, location: event.location })
      if (event.kind === "error" && !event.requestId) {
        const error = new LocationException((event.code as LocationErrorCode) || "internal", event.message || "location failed")
        this.listener?.({ ok: false, error })
        if (terminal.has(error.code)) this.listener = null
      }
    }
  }
}

export async function loadWasmEngine(): Promise<LocationEngine> {
  const wasm = await import("./generated/geeknative_location.js")
  const init = (wasm as { default?: () => Promise<unknown> }).default
  if (typeof init === "function") await init()
  const ptr = wasm.locationNew()
  return {
    handle: (input) => wasm.locationHandle(ptr, input),
    takeEvents: () => wasm.locationTakeEvents(ptr),
    reset: () => wasm.locationHandle(ptr, JSON.stringify({ protocol: 1, kind: "reset" })),
    free: () => wasm.locationFree(ptr),
  }
}
