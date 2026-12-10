# geeknative-brightness

Screen brightness for a geeknative app. App Rust calls `geeknative_brightness::get_brightness` and `geeknative_brightness::set_brightness`. Cargo links this crate into `liblogic`. The iOS and Android hosts in this package read and write the screen brightness and return a JSON envelope through `geeknative-sdk-core`. Web has no brightness API.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-brightness
```

From `logic/src/`:

```rust
let level = geeknative_brightness::get_brightness().await?;
geeknative_brightness::set_brightness(0.6).await?;
```

`level` is between `0` and `1`. On iOS the change lasts until the device locks. On Android `set_brightness` changes the current activity window, so the `Context` passed into the host must be an `Activity`. System brightness (`set_system_brightness`, `get_system_brightness_mode`, `set_system_brightness_mode`) is Android only and needs `WRITE_SETTINGS`. `request_permission` opens the system settings screen. Call `get_permission` again after the user comes back.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:brightness`, then `@geeknative/brightness` on npm.
