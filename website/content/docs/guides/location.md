---
title: Location
description: Shared foreground location in Rust logic across Web, iOS, and Android through geeknative-location.
---

`geeknative-location` lets your shared Rust application crate (`logic/src/lib.rs`) request foreground location permission, validate GPS fixes, and update your `<Name>Store` across Web, iOS, and Android — without bundling location code in apps that don't declare it.

Apps ship **one** Rust binary (`logic`). When you opt into `"sdks": ["location"]` in `contracts/app.json`, `make gen` links the `geeknative-location` Rust crate into `logic` and generates and registers each platform's native foreground location plugin (`Generated/Sdks/Location/` on iOS, `generated/sdks/location/` on Android, `generated/sdks/location.ts` on Web) automatically.

The 0.1.0 release covers foreground location only (no background tracking, geofencing, or maps).

## 1. Enable `"location"` and declare platform permissions

Add `"sdks": ["location"]` to `contracts/app.json`:

```json
{
  "name": "My App",
  "id": "com.example.myapp",
  "version": "1.0.0",
  "build": 1,
  "defaultLocale": "en",
  "consistency": "adapted",
  "sdks": ["location"]
}
```

Declare foreground permissions on iOS (`apps/ios/Config/App.xcconfig`) and Android (`apps/android/app/src/main/AndroidManifest.xml`):

```
INFOPLIST_KEY_NSLocationWhenInUseUsageDescription = This app uses your location while open.
```

```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
```

Then run `make gen`. `make gen`:
- Materializes `.geeknative/sdks/location` and adds `geeknative-location` to `logic/Cargo.toml`.
- Generates the native iOS, Android, and Web location plugins and wires them into `AppSdks` (`LogicSdk.configureLive` / `MainActivity` / `configureLiveLogicSdk`) with zero Xcode, Gradle, or npm dependency edits.
- Checks the iOS usage string and Android manifest permissions during `make check`.

## 2. Write shared location logic in `logic/src/lib.rs`

Call `geeknative_location::request_permission` and `geeknative_location::get_current_location` inside a `pub async fn` and return an action for your store's reducer:

```rust
pub async fn capture_current_location() -> LocationAction {
    let permission = match geeknative_location::request_permission(true).await {
        Ok(permission) => permission,
        Err(error) => return LocationAction::CaptureFailed { message: error.message },
    };

    if !permission.granted {
        return LocationAction::PermissionDenied;
    }

    match geeknative_location::get_current_location(geeknative_location::LocationOptions::high()).await {
        Ok(fix) => LocationAction::Captured {
            latitude: fix.latitude,
            longitude: fix.longitude,
            accuracy_meters: fix.accuracy,
        },
        Err(error) => LocationAction::CaptureFailed { message: error.message },
    }
}
```

## 3. Call from each ViewModel and test deterministically

Each platform's `<Name>ViewModel` (`use<Name>ViewModel` on Web) calls the generated `captureCurrentLocation()` binding and dispatches the returned `LocationAction` into `LocationStore`.

For deterministic tests without prompting the OS:
- **Rust (`cargo test`)**: `sdk::plugin::install_mock_plugin("location", |method, _payload| ...)`
- **Web (`vitest`)**: `registerLogicPlugin('location', async (method, payload) => ...)`
- **iOS (`AppTests`) / Android (`Robolectric`)**: `LogicSdk.registerPlugin("location") { method, payload in ... }`
- **iOS (`AppUITests`)**: set `app.launchEnvironment["GEEKNATIVE_MOCK_PLUGIN_LOCATION"]` to a JSON object mapping plugin methods (`requestPermission`, `getCurrentLocation`) to `{ "ok": true, "data": ... }` envelopes.

## Rust API summary

| Function | Returns | Description |
|---|---|---|
| `get_permission()` | `Result<LocationPermission, LocationError>` | Reads current foreground permission state without prompting |
| `request_permission(precise: bool)` | `Result<LocationPermission, LocationError>` | Prompts for foreground location permission when needed |
| `get_current_location(options: LocationOptions)` | `Result<GeoLocation, LocationError>` | Validates options, requests one GPS fix, and validates coordinates |
| `get_last_known_location()` | `Result<Option<GeoLocation>, LocationError>` | Reads cached platform location if available |
