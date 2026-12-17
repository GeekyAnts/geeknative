# geeknative-camera

Camera capture, video recording, and barcode scanning for a geeknative app. App Rust calls `geeknative_camera::capture_photo`, `geeknative_camera::record_video`, and `geeknative_camera::scan_barcode`. Cargo links this crate into `liblogic`. The iOS and Android hosts open the device camera app, and the web host does the same on a phone or tablet. A photo comes back as one full-quality JPEG. A video comes back as a `file:` or `blob:` URL. A scan takes one still and returns the first barcode in it. A desktop browser uses the webcam. Video on a desktop browser records for `max_duration_seconds`, or 15 seconds when that limit is `0`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-camera
```

From a feature crate:

```rust
let shot = geeknative_camera::capture_photo(&geeknative_camera::CameraOptions::back()).await?;
```

| Function | What it does |
|---|---|
| `request_permission() -> Result<String, PluginError>` | Asks for camera permission. |
| `get_permission() -> Result<String, PluginError>` | Returns `granted`, `denied`, or `undetermined`. |
| `capture_photo(options) -> Result<Photo, PluginError>` | Opens the camera and returns one full-quality JPEG as `{ mime_type, width, height, base64 }`. `base64` is the raw bytes, without a data-URL prefix. |
| `record_video(options) -> Result<Video, PluginError>` | Opens the camera in video mode and returns `{ mime_type, uri, duration_ms, width, height }` when the person stops. `uri` is a `file:` URL on iOS and Android, and a `blob:` URL on web. |
| `scan_barcode(options) -> Result<Barcode, PluginError>` | Takes one still and returns the first barcode of an accepted type as `{ type, value }`. No barcode in that still is `not_found`. A browser without `BarcodeDetector` returns `unavailable`. |

`CameraOptions::back()` and `CameraOptions::front()` choose the camera for `capture_photo`. On Android, `front()` asks the camera app for the front camera. A desktop browser takes a still from the webcam at the largest size the camera offers.

`VideoOptions::back()` and `VideoOptions::front()` start at high quality with no duration limit. `max_duration(seconds)` sets the limit. `0` leaves the length to the device camera, and a desktop browser records for 15 seconds in that case. `low_quality()` switches the preset.

`ScanOptions::back()` and `ScanOptions::front()` accept every symbology the host can read. `types(&["qr", "ean13"])` limits the list. Names are `qr`, `ean13`, `ean8`, `code128`, `code39`, `code93`, `upce`, `pdf417`, `aztec`, `data_matrix`, `itf`, and `codabar`.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:camera`, then `@geeknative/camera` on npm.
