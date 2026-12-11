# geeknative-image-picker

The system photo library and camera for a geeknative app. App Rust calls `geeknative_image_picker::launch_library` or `geeknative_image_picker::launch_camera`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts open the platform picker and return a JSON envelope through `geeknative-sdk-core`.

iOS uses `PHPickerViewController` and `UIImagePickerController`. Android uses the system photo picker and the camera app. Web uses the browser file dialog. A screen draws the returned `uri` with SwiftUI `Image`, Compose `Image`, or `<img>`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-image-picker
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:image-picker`, then `@geeknative/image-picker` on npm.
