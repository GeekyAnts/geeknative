# geeknative-device

Device information for a geeknative app. App Rust calls `geeknative_device::get_info`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-device
```

From `logic/src/`:

```rust
let info = geeknative_device::get_info().await?;
```

`info.device_type` is `unknown`, `phone`, `tablet`, `desktop`, or `tv`. Fields the platform does not report are `null`. On iOS 16 and newer, `info.device_name` is the generic "iPhone" unless the app has the user-assigned device name entitlement.

`is_rooted_experimental` only checks for well-known files. It can be wrong. `is_sideloading_enabled` is Android only and needs `REQUEST_INSTALL_PACKAGES`.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:device`, then `@geeknative/device` on npm.
