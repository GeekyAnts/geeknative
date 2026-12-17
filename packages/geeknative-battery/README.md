# geeknative-battery

Battery level and power state for a geeknative app. App Rust calls `geeknative_battery::get_power_state`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device battery and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-battery
```

From a feature crate:

```rust
let power = geeknative_battery::get_power_state().await?;
```

`power.battery_level` is between `0` and `1`, or `-1` when the device does not report a level. `power.battery_state` is `unknown`, `unplugged`, `charging`, `full`, or `not_charging`. This package has no listeners. Read the state again when the app needs a new value.

| Function | What it does |
|---|---|
| `is_available() -> Result<bool, PluginError>` | Whether this device can report a battery. False on the iOS simulator and on browsers without the Battery Status API. |
| `get_battery_level() -> Result<f64, PluginError>` | Battery level from `0` to `1`, or `-1` when the device does not provide it. |
| `get_battery_state() -> Result<String, PluginError>` | `unknown`, `unplugged`, `charging`, `full`, or `not_charging`. |
| `is_low_power_mode_enabled() -> Result<bool, PluginError>` | Power Saver on Android, Low Power Mode on iOS. False when the platform does not report it. |
| `get_power_state() -> Result<PowerState, PluginError>` | Level, charging state, and low-power mode in one reading. |
| `is_battery_optimization_enabled() -> Result<bool, PluginError>` | Whether Android battery optimization is on for this app. Always false on iOS and web. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:battery`, then `@geeknative/battery` on npm.
