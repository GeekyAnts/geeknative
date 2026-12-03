# Android example

The template Android app depends on `com.geeknative:geeknative-location` through a Gradle included build. Home has a Location button that reads a fix.

From `template`:

```sh
make run-android
```

To publish the library for any other app:

```sh
cd location/android
../scripts/build-native.sh android
# then, using a Gradle 9.8 wrapper:
# ./gradlew :geeknative-location:publishToMavenLocal
```

```kotlin
dependencies {
    implementation("com.geeknative:geeknative-location:0.1.0")
}
```
