import assert from "node:assert/strict"
import test from "node:test"
import { createLocationPlugin, GeekNativeLocation, LOCATION_SDK_ID } from "../src/index.ts"

test("plugin requestPermission + getCurrentLocation reuses prompt fix and returns envelope", async () => {
  assert.equal(LOCATION_SDK_ID, "location")
  let calls = 0
  const plugin = createLocationPlugin({
    permissions: {
      async query() {
        return { state: calls > 0 ? "granted" : "prompt" }
      },
    },
    geolocation: {
      getCurrentPosition(success) {
        calls += 1
        success({
          coords: {
            latitude: 12.9716,
            longitude: 77.5946,
            accuracy: 6,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
          },
          timestamp: 1_700_000_000_000,
        } as GeolocationPosition)
      },
    },
  })

  const permEnvelope = JSON.parse(await plugin("requestPermission", JSON.stringify({ precise: true })))
  assert.equal(permEnvelope.ok, true)
  assert.equal(permEnvelope.data.granted, true)
  assert.equal(permEnvelope.data.status, "granted")

  const fixEnvelope = JSON.parse(
    await plugin("getCurrentLocation", JSON.stringify({ accuracy: "high", timeoutMs: 15000, maximumAgeMs: 0 })),
  )
  assert.equal(fixEnvelope.ok, true)
  assert.equal(fixEnvelope.data.latitude, 12.9716)
  assert.equal(fixEnvelope.data.longitude, 77.5946)
  assert.equal(calls, 1)

  const lastKnown = JSON.parse(await plugin("getLastKnownLocation", "{}"))
  assert.equal(lastKnown.ok, true)
  assert.equal(lastKnown.data.latitude, 12.9716)
})

test("permission denial returns denied status on requestPermission and permission_denied on getCurrentLocation", async () => {
  const plugin = createLocationPlugin({
    permissions: {
      async query() {
        return { state: "prompt" }
      },
    },
    geolocation: {
      getCurrentPosition(_success, error) {
        error?.({
          code: 1,
          message: "User denied Geolocation",
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError)
      },
    },
  })

  const permEnvelope = JSON.parse(await plugin("requestPermission", JSON.stringify({ precise: true })))
  assert.equal(permEnvelope.ok, true)
  assert.equal(permEnvelope.data.granted, false)
  assert.equal(permEnvelope.data.status, "denied")
  assert.equal(permEnvelope.data.canAskAgain, false)

  const fixEnvelope = JSON.parse(await plugin("getCurrentLocation", "{}"))
  assert.equal(fixEnvelope.ok, false)
  assert.equal(fixEnvelope.code, "permission_denied")
})

test("missing or insecure geolocation reports provider_unavailable", async () => {
  const location = new GeekNativeLocation({ geolocation: null })
  await assert.rejects(
    () => location.getCurrentPosition(),
    (error: unknown) => {
      assert.equal((error as { code: string }).code, "provider_unavailable")
      return true
    },
  )

  const plugin = createLocationPlugin({ geolocation: null })
  const res = JSON.parse(await plugin("getCurrentLocation", "{}"))
  assert.equal(res.ok, false)
  assert.equal(res.code, "provider_unavailable")
})
