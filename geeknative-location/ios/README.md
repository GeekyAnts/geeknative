# geeknative-location for iOS

Swift package. Version 0.1.0. Core Location stays in this package. The Rust engine is the `GeekNativeLocationFFI` XCFramework.

## Install

In Xcode: File, Add Package Dependencies, and choose this directory (`geeknative-location/ios`). Or in `Package.swift`:

```swift
.package(path: "../ios")
```

Build the framework first, from the repository root:

```sh
geeknative-location/scripts/build-native.sh ios
```

Add `NSLocationWhenInUseUsageDescription` to the app. Do not enable background location mode for 0.1.0.

```swift
let location = GeekNativeLocation()
let permission = try await location.requestForegroundPermissions()
if permission.granted {
    let fix = try await location.getCurrentPosition(options: LocationOptions(accuracy: .high))
    print(fix.latitude, fix.longitude)
}
```
