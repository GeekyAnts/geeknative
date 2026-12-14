# geeknative-sensors

Device motion, pressure, light, and step count for a geeknative app. This mirrors expo-sensors. App Rust calls `geeknative_sensors::accelerometer_add_listener` and `geeknative_sensors::accelerometer_take_updates`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-sensors
```

From `logic/src/`:

```rust
let _id = geeknative_sensors::accelerometer_add_listener().await?;
let samples = geeknative_sensors::accelerometer_take_updates().await?;
```

`samples` are the readings since the last take. The same pair exists for the gyroscope, magnetometer, uncalibrated magnetometer, barometer, light sensor, device motion, and pedometer (`pedometer_watch_step_count`). `geeknative_sensors::GRAVITY` is `9.80665`. A platform that cannot perform a call returns `unavailable`, `permission_denied`, `not_allowed`, or `invalid_range`.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:sensors`, then `@geeknative/sensors` on npm.
