export const geekNativeLocationVersion = "0.1.0"
export const LOCATION_SDK_ID = "location"

export type LocationAccuracy = "high" | "balanced" | "low" | "lowest"

export type PermissionStatus = "granted" | "denied" | "restricted" | "unknown"

export interface LocationPermission {
  status: PermissionStatus
  granted: boolean
  precise: boolean
  canAskAgain: boolean
}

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
  accuracy?: LocationAccuracy
  timeoutMs?: number
  maximumAgeMs?: number
  distanceInterval?: number
}

export type LocationErrorCode =
  | "not_installed"
  | "permission_denied"
  | "permission_restricted"
  | "location_services_disabled"
  | "provider_unavailable"
  | "timeout"
  | "location_unavailable"
  | "invalid_configuration"
  | "invalid_location"
  | "request_cancelled"
  | "internal"

export class LocationException extends Error {
  readonly code: LocationErrorCode
  readonly detail?: string

  constructor(code: LocationErrorCode, message: string, detail?: string) {
    super(message)
    this.name = "LocationException"
    this.code = code
    if (detail !== undefined) this.detail = detail
  }
}

export interface BrowserGeolocation {
  getCurrentPosition(
    success: (position: GeolocationPosition) => void,
    error?: (error: GeolocationPositionError) => void,
    options?: PositionOptions,
  ): void
  watchPosition?(
    success: (position: GeolocationPosition) => void,
    error?: (error: GeolocationPositionError) => void,
    options?: PositionOptions,
  ): number
  clearWatch?(id: number): void
}

export interface BrowserPermissions {
  query(descriptor: { name: "geolocation" }): Promise<{ state: "granted" | "denied" | "prompt" }>
}

export interface LocationPluginOptions {
  geolocation?: BrowserGeolocation | null
  permissions?: BrowserPermissions | null
  secureContext?: boolean
}

export type WebLocationPluginHandler = (method: string, payloadJson: string) => Promise<string>

function okEnvelope(data: unknown): string {
  return JSON.stringify({ ok: true, data })
}

function errEnvelope(code: LocationErrorCode, message: string, detail?: string): string {
  const out: Record<string, unknown> = { ok: false, code, message }
  if (detail !== undefined) out.detail = detail
  return JSON.stringify(out)
}

function toPositionOptions(options: LocationOptions): PositionOptions {
  return {
    enableHighAccuracy: options.accuracy === "high",
    timeout: options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 15_000,
    maximumAge: options.maximumAgeMs && options.maximumAgeMs > 0 ? options.maximumAgeMs : 0,
  }
}

function fromPosition(position: GeolocationPosition, source = "geolocation"): GeoLocation {
  const coords = position.coords
  const timestamp = position.timestamp > 0 ? Math.round(position.timestamp) : Date.now()
  const fix: GeoLocation = {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: Number.isFinite(coords.accuracy) && coords.accuracy >= 0 ? coords.accuracy : 0,
    timestamp,
    source,
  }
  if (coords.altitude != null && Number.isFinite(coords.altitude)) fix.altitude = coords.altitude
  if (coords.altitudeAccuracy != null && Number.isFinite(coords.altitudeAccuracy) && coords.altitudeAccuracy >= 0) {
    fix.altitudeAccuracy = coords.altitudeAccuracy
  }
  if (coords.speed != null && Number.isFinite(coords.speed) && coords.speed >= 0) fix.speed = coords.speed
  if (coords.heading != null && Number.isFinite(coords.heading) && coords.heading >= 0) fix.heading = coords.heading
  return fix
}

function mapPositionError(error: GeolocationPositionError): LocationException {
  if (error.code === 1) {
    return new LocationException("permission_denied", error.message || "location permission was denied")
  }
  if (error.code === 3) {
    return new LocationException("timeout", error.message || "location request timed out")
  }
  return new LocationException("location_unavailable", error.message || "location is unavailable")
}

/**
 * Native browser implementation of the `geeknative-location` platform contract.
 * Can be called directly from TypeScript or wired into Rust `logic` via `createLocationPlugin`.
 */
export class GeekNativeLocation {
  private readonly geolocation: BrowserGeolocation | null
  private readonly permissions: BrowserPermissions | null
  private readonly secureOverride: boolean | undefined
  private lastKnown: GeoLocation | null = null
  private promptCache: { fix: GeoLocation; capturedAtMs: number } | null = null

  constructor(options: LocationPluginOptions = {}) {
    this.geolocation = options.geolocation === undefined
      ? (typeof navigator !== "undefined" && navigator.geolocation ? navigator.geolocation : null)
      : options.geolocation
    this.permissions = options.permissions === undefined
      ? (typeof navigator !== "undefined" && navigator.permissions ? (navigator.permissions as BrowserPermissions) : null)
      : options.permissions
    this.secureOverride = options.secureContext
  }

  available(): boolean {
    if (!this.geolocation) return false
    if (this.secureOverride !== undefined) return this.secureOverride
    if (typeof window === "undefined") return true
    return window.isSecureContext
  }

  async getPermission(): Promise<LocationPermission> {
    if (!this.available()) {
      return { status: "denied", granted: false, precise: false, canAskAgain: false }
    }
    if (this.permissions?.query) {
      try {
        const result = await this.permissions.query({ name: "geolocation" })
        if (result.state === "granted") {
          return { status: "granted", granted: true, precise: true, canAskAgain: true }
        }
        if (result.state === "denied") {
          return { status: "denied", granted: false, precise: false, canAskAgain: false }
        }
      } catch {
        // Fall through to unknown/prompt state when Permissions API does not support geolocation.
      }
    }
    return { status: "unknown", granted: false, precise: false, canAskAgain: true }
  }

  async requestPermission(precise = true): Promise<LocationPermission> {
    if (!this.available() || !this.geolocation) {
      throw new LocationException("provider_unavailable", "geolocation is unavailable in this browser context")
    }
    const current = await this.getPermission()
    if (current.status === "granted") {
      return { status: "granted", granted: true, precise, canAskAgain: true }
    }
    if (current.status === "denied" && !current.canAskAgain) {
      return current
    }

    const geo = this.geolocation
    return new Promise<LocationPermission>((resolve, reject) => {
      geo.getCurrentPosition(
        (position) => {
          const fix = fromPosition(position)
          this.lastKnown = fix
          this.promptCache = { fix, capturedAtMs: Date.now() }
          resolve({ status: "granted", granted: true, precise, canAskAgain: true })
        },
        async (error) => {
          if (error.code === 1) {
            resolve({ status: "denied", granted: false, precise: false, canAskAgain: false })
            return
          }
          const after = await this.getPermission()
          if (after.granted) {
            resolve({ status: "granted", granted: true, precise, canAskAgain: true })
            return
          }
          reject(mapPositionError(error))
        },
        { enableHighAccuracy: precise, timeout: 15_000, maximumAge: 0 },
      )
    })
  }

  async getCurrentPosition(options: LocationOptions = {}): Promise<GeoLocation> {
    if (!this.available() || !this.geolocation) {
      throw new LocationException("provider_unavailable", "geolocation is unavailable in this browser context")
    }

    if (this.promptCache && Date.now() - this.promptCache.capturedAtMs <= 5_000) {
      const cached = this.promptCache.fix
      this.promptCache = null
      return cached
    }
    this.promptCache = null

    if (options.maximumAgeMs && options.maximumAgeMs > 0 && this.lastKnown) {
      const age = Date.now() - this.lastKnown.timestamp
      if (age >= 0 && age <= options.maximumAgeMs) {
        return { ...this.lastKnown, source: "cache" }
      }
    }

    const geo = this.geolocation
    return new Promise<GeoLocation>((resolve, reject) => {
      geo.getCurrentPosition(
        (position) => {
          const fix = fromPosition(position)
          this.lastKnown = fix
          resolve(fix)
        },
        (error) => reject(mapPositionError(error)),
        toPositionOptions(options),
      )
    })
  }

  async getLastKnownPosition(): Promise<GeoLocation | null> {
    if (!this.available()) {
      throw new LocationException("provider_unavailable", "geolocation is unavailable in this browser context")
    }
    return this.lastKnown
  }

  async invokePlugin(method: string, payloadJson: string): Promise<string> {
    try {
      const payload = payloadJson ? (JSON.parse(payloadJson) as Record<string, unknown>) : {}
      switch (method) {
        case "getPermission": {
          const permission = await this.getPermission()
          return okEnvelope(permission)
        }
        case "requestPermission": {
          const precise = payload.precise !== false
          const permission = await this.requestPermission(precise)
          return okEnvelope(permission)
        }
        case "getCurrentLocation": {
          const fix = await this.getCurrentPosition({
            accuracy: (payload.accuracy as LocationAccuracy | undefined) ?? "balanced",
            timeoutMs: typeof payload.timeoutMs === "number" ? payload.timeoutMs : 15_000,
            maximumAgeMs: typeof payload.maximumAgeMs === "number" ? payload.maximumAgeMs : 0,
            distanceInterval: typeof payload.distanceInterval === "number" ? payload.distanceInterval : 0,
          })
          return okEnvelope(fix)
        }
        case "getLastKnownLocation": {
          const fix = await this.getLastKnownPosition()
          return okEnvelope(fix)
        }
        default:
          return errEnvelope("invalid_configuration", `Unknown location plugin method '${method}'`)
      }
    } catch (error) {
      if (error instanceof LocationException) {
        return errEnvelope(error.code, error.message, error.detail)
      }
      return errEnvelope("internal", error instanceof Error ? error.message : String(error))
    }
  }
}

/**
 * Creates a host plugin handler for `registerLogicPlugin("location", createLocationPlugin())`.
 */
export function createLocationPlugin(options: LocationPluginOptions = {}): WebLocationPluginHandler {
  const sdk = new GeekNativeLocation(options)
  return (method, payloadJson) => sdk.invokePlugin(method, payloadJson)
}
