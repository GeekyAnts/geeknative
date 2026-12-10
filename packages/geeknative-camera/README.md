# geeknative-camera

One-shot camera capture for a geeknative app. App Rust calls `geeknative_camera::capture_photo`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package take one photo and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-camera
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:camera`, then `@geeknative/camera` on npm.
