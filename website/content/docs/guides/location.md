---
title: Location
description: Foreground location on Android and iOS through geeknative-location and the shared Rust engine.
---

`geeknative-location` 0.1.0 reads the device position while the app is in the foreground. Android uses `LocationManager`. iOS uses Core Location. Both send the result through the same Rust engine (`sdk::location`), which decides what to ask for next. Your code calls Kotlin or Swift. It does not call the Rust functions or read the JSON protocol.

The first release does not track in the background. There is no foreground service, no `ACCESS_BACKGROUND_LOCATION`, and no iOS background location mode.

## Install

The SDK is part of the project template, not a separate Gradle module or Swift package. `geeknative create` copies the Kotlin and Swift sources. `make gen` compiles the Rust engine into the app and writes `locationHandle`, `locationTakeEvents`, and `locationReset` into the generated bindings. Those three functions are internal. The public types are `GeekNativeLocation`, `LocationOptions`, `LocationResult`, and `LocationSubscription`.

Web does not read the browser's geolocation in this release. `apps/web/src/core/location.ts` throws if called. The wasm build still exports the three engine functions so `make gen` stays complete.

## Android

Declare the foreground permissions in `AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
```

Register the permission launcher at the start of `Activity.onCreate`, before the activity is started:

```kotlin
override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    GeekNativeLocation.attach(this)
}
```

`GeekNativeLocation.create(context)` returns the process-wide instance. Call `attach` again from the new activity after a configuration change so the permission dialog still has a host.

```kotlin
val location = GeekNativeLocation.create(context)
val permission = location.requestForegroundPermissions()
if (permission.granted) {
    val current = location.getCurrentPosition(LocationOptions(accuracy = LocationAccuracy.HIGH))
    println(current.latitude)
}
val subscription = location.watchPosition(
    LocationOptions(accuracy = LocationAccuracy.BALANCED, distanceInterval = 10.0),
) { result ->
    when (result) {
        is LocationResult.Success -> println(result.location.latitude)
        is LocationResult.Error -> println(result.error.code)
    }
}
subscription.remove()
location.dispose()
```

`getLastKnownPosition()` returns the cached fix, or `null` when the platform has none. A precise (`HIGH`) request needs fine location. Balanced, low, and lowest can work with approximate location.

## iOS

Add a When In Use purpose string. The template sets it in `Config/App.xcconfig`:

```
INFOPLIST_KEY_NSLocationWhenInUseUsageDescription = This app uses your location while you are using it.
```

Without that key, the permission request fails at runtime. Do not add `UIBackgroundModes` `location` for this release.

```swift
let location = GeekNativeLocation()
let permission = try await location.requestForegroundPermissions()
if permission.granted {
    let current = try await location.getCurrentPosition(options: LocationOptions(accuracy: .high))
    print(current.latitude)
}
let subscription = try location.watchPosition(
    options: LocationOptions(accuracy: .balanced, distanceInterval: 10)
) { result in
    switch result {
    case .success(let fix):
        print(fix.latitude)
    case .failure(let error):
        print(error.code)
    }
}
subscription.remove()
location.dispose()
```

## Options

| Field | Meaning |
|---|---|
| `accuracy` | `high`, `balanced`, `low`, or `lowest` |
| `distanceInterval` | Minimum movement, in meters, before another watch event |
| `timeIntervalMs` | Android update interval. iOS uses distance filtering |
| `timeoutMs` | How long a one-shot request may wait. The default is 15 seconds |

Missing altitude, speed, and heading stay absent. They are not reported as zero.

## Errors

`LocationErrorCode` is the same on both platforms: permission denied, permission restricted, location services disabled, provider unavailable, timeout, location unavailable, invalid configuration, invalid location, request cancelled, SDK disposed, and internal. Platform messages stay on `detail` when the system provides one.

A second `watchPosition` while one subscription is active throws `invalidConfiguration`. Call `remove()` before starting another. `remove()` and `dispose()` are safe to call twice.

## What the engine does

The SDK gives each one-shot request an id and each watch a session id. Rust returns actions (`requestPermission`, `getCurrentLocation`, `getLastKnownLocation`, `startLocationUpdates`, `stopLocationUpdates`, `updateLocationConfig`). The platform runs those actions, sends the outcome back, and drains `locationTakeEvents`. Results resume the original suspend function, async function, or subscription. A callback whose generation does not match the current request is ignored.

Going to the background stops foreground updates and keeps the session. Returning to the foreground starts them again when permission and the provider still allow it.

## Later: background tracking

The engine and the native source interfaces are the extension points. Android would add a foreground service and `ACCESS_BACKGROUND_LOCATION`. iOS would add the location background mode and `allowsBackgroundLocationUpdates`. Neither is enabled now.
