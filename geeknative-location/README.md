# geeknative-location

Version 0.1.0. Opt-in foreground location SDK for GeekNative apps on Web, iOS, and Android.

Your application logic stays in `logic/src/lib.rs` (calling `geeknative_location::request_permission` and `geeknative_location::get_current_location` inside `pub async fn`s and dispatching into `<Name>Store`). When `"sdks": ["location"]` is declared in `contracts/app.json`, `make gen` links the Rust crate into `logic` and generates and registers each platform's native foreground location plugin (`navigator.geolocation`, CoreLocation, and Android `LocationManager`) on `LogicSdk` automatically — no duplicate Rust binaries or second FFI/WASM engines.

```text
geeknative-location/
  core/                  Rust crate `geeknative-location` (linked into `logic` when `"sdks": ["location"]` is set)
  web/                   npm package `geeknative-location` (`createLocationPlugin()`)
  ios/                   Swift package `GeekNativeLocation` (`GeekNativeLocation.plugin()`)
  android/               Gradle AAR `com.geeknative:geeknative-location` (`GeekNativeLocation.plugin(context)`)
  scripts/               build-native.sh
```

## Build & verify all SDK packages

```sh
./geeknative-location/scripts/build-native.sh all
```

## Quick start in a GeekNative app

1. Add `"sdks": ["location"]` to `contracts/app.json`, declare foreground permissions in `apps/ios/Config/App.xcconfig` (`INFOPLIST_KEY_NSLocationWhenInUseUsageDescription`) and `apps/android/app/src/main/AndroidManifest.xml` (`ACCESS_COARSE_LOCATION` + `ACCESS_FINE_LOCATION`), and run `make gen`.
2. Call `geeknative_location::request_permission(true).await` and `geeknative_location::get_current_location(LocationOptions::high()).await` in `logic/src/lib.rs`.

See `website/content/docs/guides/location.md` for full details.
