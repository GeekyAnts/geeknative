# Android example

Depend on the library from an app. It is not part of the GeekNative app template.

```sh
cd geeknative-location
./scripts/build-native.sh android
```

Publish locally from `geeknative-location/android` with `./gradlew :geeknative-location:publishToMavenLocal`, then:

```kotlin
dependencies {
    implementation("com.geeknative:geeknative-location:0.1.0")
}
```

Call `GeekNativeLocation.attach(activity)` from `Activity.onCreate`, then `GeekNativeLocation.create(context)`.
