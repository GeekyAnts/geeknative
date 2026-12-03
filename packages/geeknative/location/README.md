# geeknative-location

Version 0.1.0. Foreground location for GeekNative apps on Android and iOS.

Android developers call `GeekNativeLocation`. iOS developers call the same name from Swift. Both implementations use the platform location service and one shared Rust engine, `sdk::location`. The JSON protocol stays inside the SDK.

## Distribution

This is not a standalone Maven or Swift package. The Rust engine lives in `packages/geeknative/logic` and is copied into each app by `make gen`. The Kotlin and Swift sources live in the project template (`apps/android` and `apps/ios`) and are framework-owned, so `geeknative upgrade` can replace them. A separate AAR or XCFramework would need a second build pipeline. This package is the smallest fit for the current generator.

`packages/geeknative/location/CHANGELOG.md` is the version history. The public constant is `GEEKNATIVE_LOCATION_VERSION` on Android and `geekNativeLocationVersion` on iOS.

## Use

See the website guide, Guides / Location, for setup and examples. Short version:

1. Android: declare coarse and fine location, and call `GeekNativeLocation.attach(activity)` from `Activity.onCreate`.
2. iOS: set `NSLocationWhenInUseUsageDescription`.
3. Request foreground permission, then `getCurrentPosition` or `watchPosition`.
4. Call `remove()` on the subscription and `dispose()` on the instance.

`getLastKnownPosition` returns a cached fix when the platform has one.

## Background

Not in 0.1.0. Do not add a foreground service or the iOS location background mode for this release. The native source types (`AndroidLocationProvider`, `IOSLocationProvider`) and the Rust actions are where a later release would add it.

## Tests

- `cargo test --manifest-path packages/geeknative/logic/Cargo.toml --lib location`
- Android: `LocationSdkTest`
- iOS: `LocationTests`
