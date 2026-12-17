# geeknative-brightness

Screen brightness for a geeknative app. App Rust calls `geeknative_brightness::get_brightness` and `geeknative_brightness::set_brightness`. Cargo links this crate into `liblogic`. The iOS and Android hosts in this package read and write the screen brightness and return a JSON envelope through `geeknative-sdk-core`. Web has no brightness API.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-brightness
```

From a feature crate:

```rust
let level = geeknative_brightness::get_brightness().await?;
geeknative_brightness::set_brightness(0.6).await?;
```

`level` is between `0` and `1`. On iOS the change lasts until the device locks. On Android `set_brightness` changes the current activity window, so the `Context` passed into the host must be an `Activity`. System brightness (`set_system_brightness`, `get_system_brightness_mode`, `set_system_brightness_mode`) is Android only and needs `WRITE_SETTINGS`. `request_permission` opens the system settings screen. Call `get_permission` again after the user comes back.

| Function | What it does |
|---|---|
| `request_permission() -> Result<String, PluginError>` | Asks for permission to change system brightness. On Android this opens the system settings screen. |
| `get_permission() -> Result<String, PluginError>` | Returns the current permission: `granted` or `denied`. iOS is always `granted`. |
| `is_available() -> Result<bool, PluginError>` | Whether this device can change screen brightness. True on iOS and Android. |
| `get_brightness() -> Result<f64, PluginError>` | Current screen brightness, from `0` to `1`. |
| `set_brightness(brightness) -> Result<(), PluginError>` | Sets the app screen brightness. `brightness` is from `0` to `1`. |
| `get_system_brightness() -> Result<f64, PluginError>` | Android system brightness, from `0` to `1`. |
| `set_system_brightness(brightness) -> Result<(), PluginError>` | Sets the Android system brightness and switches the mode to manual. Needs `WRITE_SETTINGS`. |
| `get_system_brightness_mode() -> Result<BrightnessMode, PluginError>` | Android brightness mode: `unknown`, `automatic`, or `manual`. |
| `set_system_brightness_mode(mode) -> Result<(), PluginError>` | Sets the Android brightness mode. `unknown` is rejected. |
| `is_using_system_brightness() -> Result<bool, PluginError>` | Whether the Android activity is following the system brightness. |
| `restore_system_brightness() -> Result<(), PluginError>` | Makes the Android activity follow the system brightness again. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:brightness`, then `@geeknative/brightness` on npm.
