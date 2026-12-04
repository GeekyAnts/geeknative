# geeknative-location for iOS

Pure Swift package (`GeekNativeLocation`, iOS 17+) wrapping CoreLocation foreground (`WhenInUse`) authorization and one-shot GPS fixes. Contains zero duplicate Rust static archives — Rust logic links `geeknative-location` directly into your app's `logic` crate.

## Test package

```sh
./geeknative-location/scripts/build-native.sh ios
```

## Wire into an iOS app

1. Add `geeknative-location/ios` as a Swift package dependency of your `App` target.
2. Set `INFOPLIST_KEY_NSLocationWhenInUseUsageDescription` in `Config/App.xcconfig`.
3. Register the plugin in `AppContainer.live()`:
   ```swift
   import GeekNativeLocation

   LogicSdk.registerPlugin(GeekNativeLocation.sdkId, handler: GeekNativeLocation.plugin())
   LogicSdk.configureLive()
   ```
