# geeknative-location

Foreground location for a geeknative app. App Rust calls `geeknative_location::get_current_location`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device position and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-location
```

| Function | What it does |
|---|---|
| `request_permission(precise) -> Result<String, PluginError>` | Asks the host for location permission. `precise` requests full accuracy. |
| `get_permission() -> Result<String, PluginError>` | Returns the current permission: `granted`, `denied`, or `undetermined`. |
| `get_current_location(options) -> Result<LocationFix, PluginError>` | Reads the current position. |
| `get_last_known_location() -> Result<Option<LocationFix>, PluginError>` | Returns the last fix the host already has, if any. |

`LocationOptions::high()`, `LocationOptions::balanced()`, and `LocationOptions::low()` set the accuracy passed to `get_current_location`.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:location`, then `@geeknative/location` on npm.
