# geeknative-battery

Battery level and power state for a geeknative app. App Rust calls `geeknative_battery::get_power_state`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device battery and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-battery
```

From `logic/src/`:

```rust
let power = geeknative_battery::get_power_state().await?;
```

`power.battery_level` is between `0` and `1`, or `-1` when the device does not report a level. `power.battery_state` is `unknown`, `unplugged`, `charging`, `full`, or `not_charging`. This package has no listeners. Read the state again when the app needs a new value.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:battery`, then `@geeknative/battery` on npm.
