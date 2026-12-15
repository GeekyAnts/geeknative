# geeknative-camera

Camera capture, video recording, and barcode scanning for a geeknative app. App Rust calls `geeknative_camera::capture_photo`, `geeknative_camera::record_video`, and `geeknative_camera::scan_barcode`. Cargo links this crate into `liblogic`. The iOS and Android hosts open the device camera app, and the web host does the same on a phone or tablet. A photo comes back as one full-quality JPEG. A video comes back as a `file:` or `blob:` URL. A scan takes one still and returns the first barcode in it. A desktop browser uses the webcam. Video on a desktop browser records for `max_duration_seconds`, or 15 seconds when that limit is `0`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-camera
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:camera`, then `@geeknative/camera` on npm.
