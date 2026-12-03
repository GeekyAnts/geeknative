# geeknative-location

Version 0.1.0. A separate SDK for foreground location on Android, iOS, and the web.

The Rust engine in `core/` validates fixes, correlates request ids, and returns actions. It does not open GPS, start threads, or call browser APIs. Each platform package runs those actions.

```text
geeknative-location/
  core/        Rust crate geeknative-location-core
  android/     Gradle library, Maven coordinate com.geeknative:geeknative-location
  ios/         Swift package GeekNativeLocation
  web/         npm package geeknative-location
  examples/    apps that depend on those packages
  scripts/     build-native.sh
```

## Install

| Platform | Package |
|---|---|
| Android | `com.geeknative:geeknative-location:0.1.0` after `publishToMavenLocal` |
| iOS | Swift package at `geeknative-location/ios` |
| Web | `npm install geeknative-location` from `geeknative-location/web` |

Build native artifacts first:

```sh
geeknative-location/scripts/build-native.sh all
```

Platform details are in `android/README.md`, `ios/README.md`, and `web/README.md`.

## Not in 0.1.0

Background tracking, geofencing, maps, and React Native.

## Versioning

`0.1.0` is recorded in `core/Cargo.toml`, the Android Gradle module, the web `package.json`, and `CHANGELOG.md`.
