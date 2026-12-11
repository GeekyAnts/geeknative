# geeknative-maps

Map camera, markers, and tap events for a geeknative app. App Rust calls `geeknative_maps::set_camera`, `geeknative_maps::set_markers`, and `geeknative_maps::take_events`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package store that state and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-maps
```

Place `MapView` on the screen. It draws the stored camera and markers: SwiftUI MapKit on iOS, Google Maps Compose on Android, and OpenStreetMap tiles on web. `take_events` returns pans, zooms, and taps. A marker tap is only `marker_click`.

Android reads the Google Maps key from the app manifest:

```xml
<meta-data android:name="com.google.android.geo.API_KEY" android:value="your-key" />
```

Put the value in `.env` as `MAPS_API_KEY`. iOS and web need no key.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:maps`, then `@geeknative/maps` on npm.
