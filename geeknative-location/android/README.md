# geeknative-location for Android

Pre-built Kotlin/Android plugin (`com.geeknative:geeknative-location:0.1.0`) wrapping `LocationManager` and foreground runtime permissions (`ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION`). Contains zero duplicate Rust `.so` binaries — Rust logic links `geeknative-location` directly into your app's `logic` crate.

## Build & publish locally

```sh
./geeknative-location/scripts/build-native.sh android
```

## Wire into an Android app

1. Add `mavenLocal()` to `settings.gradle.kts` and `implementation("com.geeknative:geeknative-location:0.1.0")` to `app/build.gradle.kts`.
2. Add `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION` to `AndroidManifest.xml`.
3. In `MainActivity.onCreate`:
   ```kotlin
   GeekNativeLocation.attach(this)
   super.onCreate(savedInstanceState)
   ```
4. In `AppContainer.live(context)`:
   ```kotlin
   LogicSdk.registerPlugin(GeekNativeLocation.SDK_ID, GeekNativeLocation.plugin(context))
   LogicSdk.configureLive(context)
   ```
