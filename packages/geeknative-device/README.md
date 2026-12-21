# geeknative-device

Device information for a geeknative app. App Rust calls `geeknative_device::get_info`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-device
```

From a feature crate:

```rust
let info = geeknative_device::get_info().await?;
```

`info.device_type` is `unknown`, `phone`, `tablet`, `desktop`, or `tv`. Fields the platform does not report are `null`. On iOS 16 and newer, `info.device_name` is the generic "iPhone" unless the app has the user-assigned device name entitlement.

`is_rooted_experimental` only checks for well-known files. It can be wrong. `is_sideloading_enabled` is Android only and needs `REQUEST_INSTALL_PACKAGES`.

| Function | What it does |
|---|---|
| `get_info() -> Result<DeviceInfo, PluginError>` | Reads the device snapshot. |
| `get_device_type() -> Result<String, PluginError>` | `unknown`, `phone`, `tablet`, `desktop`, or `tv`. |
| `get_uptime() -> Result<Option<f64>, PluginError>` | Milliseconds since boot. `None` on web. Android skips deep sleep. |
| `get_max_memory() -> Result<Option<i64>, PluginError>` | Maximum bytes the Android runtime will use. `None` on iOS and web. |
| `get_platform_features() -> Result<Vec<String>, PluginError>` | Android system features. Empty on iOS and web. |
| `has_platform_feature(feature) -> Result<bool, PluginError>` | Whether the device has one Android system feature. False on iOS and web. |
| `is_rooted_experimental() -> Result<bool, PluginError>` | Best-effort root or jailbreak check. This can be wrong in either direction. |
| `is_sideloading_enabled() -> Result<bool, PluginError>` | Whether Android allows this app to request package installs. False on iOS and web. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:device`, then `@geeknative/device` on npm.
