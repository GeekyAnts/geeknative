import assert from "node:assert/strict"
import test from "node:test"
import { GeekNativeLocation, type LocationEngine } from "../src/index.ts"

function engine(): LocationEngine & { inputs: string[] } {
  const inputs: string[] = []
  return {
    inputs,
    handle(input: string) {
      inputs.push(input)
      const json = JSON.parse(input) as { kind?: string; requestId?: string; sessionId?: string }
      if (json.kind === "get_current_location") {
        return JSON.stringify([{ op: "getCurrentLocation", requestId: json.requestId, generation: 1, accuracy: "high", timeoutMs: 1000 }])
      }
      if (json.kind === "start_tracking") {
        return JSON.stringify([{ op: "startLocationUpdates", sessionId: json.sessionId, generation: 2, accuracy: "balanced", timeoutMs: 0 }])
      }
      if (json.kind === "stop_tracking") {
        return JSON.stringify([{ op: "stopLocationUpdates", sessionId: json.sessionId, generation: 2 }])
      }
      return "[]"
    },
    takeEvents() {
      const last = JSON.parse(inputs.at(-1) || "{}") as { kind?: string; requestId?: string; location?: unknown; code?: string; message?: string }
      if (last.kind === "current_location_result" && last.location) {
        return JSON.stringify([{ kind: "location", requestId: last.requestId, location: last.location }])
      }
      if (last.kind === "current_location_result" && last.code) {
        return JSON.stringify([{ kind: "error", requestId: last.requestId, code: last.code, message: last.message }])
      }
      if (last.kind === "location_received") {
        return JSON.stringify([{ kind: "location", location: (last as { location: unknown }).location }])
      }
      return "[]"
    },
    reset() { return "[]" },
  }
}

test("current position returns the browser fix", async () => {
  const location = new GeekNativeLocation(engine(), {
    getCurrentPosition(success) {
      success({ coords: { latitude: 12.9, longitude: 77.6, accuracy: 5, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: 10 } as GeolocationPosition)
    },
    watchPosition() { return 1 },
    clearWatch() {},
  })
  const fix = await location.getCurrentPosition({ accuracy: "high" })
  assert.equal(fix.latitude, 12.9)
  assert.equal(fix.longitude, 77.6)
  assert.equal(fix.altitude, undefined)
})

test("permission denial becomes permission_denied", async () => {
  const location = new GeekNativeLocation(engine(), {
    getCurrentPosition(_success, error) {
      error?.({ code: 1, message: "denied", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError)
    },
    watchPosition() { return 1 },
    clearWatch() {},
  })
  await assert.rejects(() => location.getCurrentPosition(), (error: unknown) => {
    assert.equal((error as { code: string }).code, "permission_denied")
    return true
  })
})

test("watch cleanup clears the browser watch", async () => {
  let cleared = 0
  const location = new GeekNativeLocation(engine(), {
    getCurrentPosition() {},
    watchPosition(success) {
      success({ coords: { latitude: 1, longitude: 2, accuracy: 3, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: 4 } as GeolocationPosition)
      return 7
    },
    clearWatch() { cleared += 1 },
  })
  const seen: number[] = []
  const subscription = location.watchPosition({}, (result) => {
    if (result.ok) seen.push(result.location.latitude)
  })
  assert.deepEqual(seen, [1])
  subscription.remove()
  assert.equal(cleared, 1)
})

test("insecure or missing geolocation is unavailable", async () => {
  const location = new GeekNativeLocation(engine(), null)
  await assert.rejects(() => location.getCurrentPosition(), (error: unknown) => {
    assert.equal((error as { code: string }).code, "provider_unavailable")
    return true
  })
})
