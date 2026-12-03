# iOS example

Add the Swift package at `location/ios` to an app, then:

```swift
let location = GeekNativeLocation()
let permission = try await location.requestForegroundPermissions()
if permission.granted {
    let fix = try await location.getCurrentPosition()
    print(fix.latitude, fix.longitude)
}
```

Set `NSLocationWhenInUseUsageDescription`. Build `GeekNativeLocationFFI.xcframework` with `location/scripts/build-native.sh ios` before resolving the package.
