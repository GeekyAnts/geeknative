# geeknative-location for Android

Kotlin library. Version 0.1.0. It packages `libgeeknative_location` and talks to the Rust engine through JNA. Your code calls `GeekNativeLocation`.

## Install

Publish once from this folder:

```sh
./gradlew :geeknative-location:publishToMavenLocal
```

```kotlin
repositories { mavenLocal() }
dependencies { implementation("com.geeknative:geeknative-location:0.1.0") }
```

Call `GeekNativeLocation.attach(activity)` at the start of `Activity.onCreate`, then `GeekNativeLocation.create(context)`.

The manifest of the app must include `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION`.

## Build the native library

From the repository root:

```sh
geeknative-location/scripts/build-native.sh android
```

That writes `libgeeknative_location.so` into `src/main/jniLibs` before you publish the AAR.
