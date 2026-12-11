# geeknative-camera

One-shot camera capture for a geeknative app. App Rust calls `geeknative_camera::capture_photo`. Cargo links this crate into `liblogic`. The iOS and Android hosts open the device camera app, and the web host does the same on a phone or tablet. The photo comes back as one full-quality JPEG through `geeknative-sdk-core`. A desktop browser takes a still from the webcam at the largest size that camera offers.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-camera
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:camera`, then `@geeknative/camera` on npm.
