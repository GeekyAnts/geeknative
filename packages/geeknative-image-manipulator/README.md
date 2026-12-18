# geeknative-image-manipulator

Resize, rotate, flip, and crop a local image for a geeknative app. App Rust calls `geeknative_image_manipulator::manipulate`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts transform the bitmap with the platform graphics API and return a JSON envelope through `geeknative-sdk-core`.

iOS uses `UIGraphicsImageRenderer`. Android uses `Bitmap`. Web uses the canvas. A screen draws the returned `uri` with SwiftUI `Image`, Compose `Image`, or `<img>`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-image-manipulator
```

| Function | What it does |
|---|---|
| `manipulate(uri, actions, save) -> Result<ManipulatedImage, PluginError>` | Loads `uri` (`file` or `data:image/...`), applies `actions`, and saves the result. |

`SaveOptions::jpeg(compress)`, `SaveOptions::png()`, and `SaveOptions::webp(compress)` choose the file written by `manipulate`.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:image-manipulator`, then `@geeknative/image-manipulator` on npm.
