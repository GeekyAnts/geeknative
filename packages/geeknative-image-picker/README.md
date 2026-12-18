# geeknative-image-picker

The system photo library and camera for a geeknative app. App Rust calls `geeknative_image_picker::launch_library` or `geeknative_image_picker::launch_camera`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts open the platform picker and return a JSON envelope through `geeknative-sdk-core`.

iOS uses `PHPickerViewController` and `UIImagePickerController`. Android uses the system photo picker and the camera app. Web uses the browser file dialog. A screen draws the returned `uri` with SwiftUI `Image`, Compose `Image`, or `<img>`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-image-picker
```

| Function | What it does |
|---|---|
| `request_camera_permission() -> Result<String, PluginError>` | Asks the host for camera permission. Returns `granted`, `denied`, or `undetermined`. |
| `get_camera_permission() -> Result<String, PluginError>` | Returns the current camera permission: `granted`, `denied`, or `undetermined`. |
| `request_media_library_permission() -> Result<String, PluginError>` | Asks the host for photo library permission. Returns `granted`, `denied`, or `undetermined`. |
| `get_media_library_permission() -> Result<String, PluginError>` | Returns the current photo library permission: `granted`, `denied`, or `undetermined`. |
| `launch_camera(options) -> Result<PickResult, PluginError>` | Opens the system camera. A dismiss is `canceled: true` and an empty `assets` list. |
| `launch_library(options) -> Result<PickResult, PluginError>` | Opens the system photo library. A dismiss is `canceled: true` and an empty `assets` list. |

`PickOptions::library()` asks for one image from the library, at full quality, with no crop UI. `PickOptions::camera()` asks for one photo from the back camera.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:image-picker`, then `@geeknative/image-picker` on npm.
