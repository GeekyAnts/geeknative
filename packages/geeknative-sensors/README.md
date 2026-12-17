# geeknative-sensors

Device motion, pressure, light, and step count for a geeknative app. This mirrors expo-sensors. App Rust calls `geeknative_sensors::accelerometer_add_listener` and `geeknative_sensors::accelerometer_take_updates`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-sensors
```

From a feature crate:

```rust
let _id = geeknative_sensors::accelerometer_add_listener().await?;
let samples = geeknative_sensors::accelerometer_take_updates().await?;
```

`samples` are the readings since the last take. The same pair exists for the gyroscope, magnetometer, uncalibrated magnetometer, barometer, light sensor, device motion, and pedometer (`pedometer_watch_step_count`). `geeknative_sensors::GRAVITY` is `9.80665`. A platform that cannot perform a call returns `unavailable`, `permission_denied`, `not_allowed`, or `invalid_range`.

| Function | What it does |
|---|---|
| `accelerometer_is_available() -> Result<bool, PluginError>` | Whether this device can report acceleration in g. |
| `accelerometer_get_permissions() -> Result<Permission, PluginError>` | Current accelerometer permission. Granted when the OS does not prompt. |
| `accelerometer_request_permissions() -> Result<Permission, PluginError>` | Asks for accelerometer permission. Granted when the OS does not prompt. |
| `accelerometer_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the accelerometer update interval in milliseconds. |
| `accelerometer_add_listener() -> Result<Subscription, PluginError>` | Starts accelerometer updates and returns a subscription id. |
| `accelerometer_remove_subscription(id) -> Result<(), PluginError>` | Stops one accelerometer subscription. |
| `accelerometer_remove_all_listeners() -> Result<(), PluginError>` | Stops every accelerometer subscription. |
| `accelerometer_has_listeners() -> Result<bool, PluginError>` | Whether any accelerometer subscription is active. |
| `accelerometer_get_listener_count() -> Result<u32, PluginError>` | How many accelerometer subscriptions are active. |
| `accelerometer_take_updates() -> Result<Vec<Vector3>, PluginError>` | Accelerometer samples since the last take, then clears them. |
| `gyroscope_is_available() -> Result<bool, PluginError>` | Whether this device can report rotation rate in radians per second. |
| `gyroscope_get_permissions() -> Result<Permission, PluginError>` | Current gyroscope permission. Granted when the OS does not prompt. |
| `gyroscope_request_permissions() -> Result<Permission, PluginError>` | Asks for gyroscope permission. Granted when the OS does not prompt. |
| `gyroscope_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the gyroscope update interval in milliseconds. |
| `gyroscope_add_listener() -> Result<Subscription, PluginError>` | Starts gyroscope updates and returns a subscription id. |
| `gyroscope_remove_subscription(id) -> Result<(), PluginError>` | Stops one gyroscope subscription. |
| `gyroscope_remove_all_listeners() -> Result<(), PluginError>` | Stops every gyroscope subscription. |
| `gyroscope_has_listeners() -> Result<bool, PluginError>` | Whether any gyroscope subscription is active. |
| `gyroscope_get_listener_count() -> Result<u32, PluginError>` | How many gyroscope subscriptions are active. |
| `gyroscope_take_updates() -> Result<Vec<Vector3>, PluginError>` | Gyroscope samples since the last take, then clears them. |
| `magnetometer_is_available() -> Result<bool, PluginError>` | Whether this device can report a calibrated magnetic field in microteslas. |
| `magnetometer_get_permissions() -> Result<Permission, PluginError>` | Current magnetometer permission. Granted when the OS does not prompt. |
| `magnetometer_request_permissions() -> Result<Permission, PluginError>` | Asks for magnetometer permission. Granted when the OS does not prompt. |
| `magnetometer_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the magnetometer update interval in milliseconds. |
| `magnetometer_add_listener() -> Result<Subscription, PluginError>` | Starts magnetometer updates and returns a subscription id. |
| `magnetometer_remove_subscription(id) -> Result<(), PluginError>` | Stops one magnetometer subscription. |
| `magnetometer_remove_all_listeners() -> Result<(), PluginError>` | Stops every magnetometer subscription. |
| `magnetometer_has_listeners() -> Result<bool, PluginError>` | Whether any magnetometer subscription is active. |
| `magnetometer_get_listener_count() -> Result<u32, PluginError>` | How many magnetometer subscriptions are active. |
| `magnetometer_take_updates() -> Result<Vec<Vector3>, PluginError>` | Magnetometer samples since the last take, then clears them. |
| `magnetometer_uncalibrated_is_available() -> Result<bool, PluginError>` | Whether this device can report an uncalibrated magnetic field in microteslas. |
| `magnetometer_uncalibrated_get_permissions() -> Result<Permission, PluginError>` | Current uncalibrated-magnetometer permission. Granted when the OS does not prompt. |
| `magnetometer_uncalibrated_request_permissions() -> Result<Permission, PluginError>` | Asks for uncalibrated-magnetometer permission. Granted when the OS does not prompt. |
| `magnetometer_uncalibrated_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the uncalibrated-magnetometer update interval in milliseconds. |
| `magnetometer_uncalibrated_add_listener() -> Result<Subscription, PluginError>` | Starts uncalibrated-magnetometer updates and returns a subscription id. |
| `magnetometer_uncalibrated_remove_subscription(id) -> Result<(), PluginError>` | Stops one uncalibrated-magnetometer subscription. |
| `magnetometer_uncalibrated_remove_all_listeners() -> Result<(), PluginError>` | Stops every uncalibrated-magnetometer subscription. |
| `magnetometer_uncalibrated_has_listeners() -> Result<bool, PluginError>` | Whether any uncalibrated-magnetometer subscription is active. |
| `magnetometer_uncalibrated_get_listener_count() -> Result<u32, PluginError>` | How many uncalibrated-magnetometer subscriptions are active. |
| `magnetometer_uncalibrated_take_updates() -> Result<Vec<Vector3>, PluginError>` | Uncalibrated magnetometer samples since the last take, then clears them. |
| `barometer_is_available() -> Result<bool, PluginError>` | Whether this device can report air pressure. |
| `barometer_get_permissions() -> Result<Permission, PluginError>` | Current barometer permission. Granted when the OS does not prompt. |
| `barometer_request_permissions() -> Result<Permission, PluginError>` | Asks for barometer permission. Granted when the OS does not prompt. |
| `barometer_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the barometer update interval in milliseconds. |
| `barometer_add_listener() -> Result<Subscription, PluginError>` | Starts barometer updates and returns a subscription id. |
| `barometer_remove_subscription(id) -> Result<(), PluginError>` | Stops one barometer subscription. |
| `barometer_remove_all_listeners() -> Result<(), PluginError>` | Stops every barometer subscription. |
| `barometer_has_listeners() -> Result<bool, PluginError>` | Whether any barometer subscription is active. |
| `barometer_get_listener_count() -> Result<u32, PluginError>` | How many barometer subscriptions are active. |
| `barometer_take_updates() -> Result<Vec<BarometerMeasurement>, PluginError>` | Barometer samples since the last take, then clears them. |
| `light_sensor_is_available() -> Result<bool, PluginError>` | Whether this device can report ambient light in lux. |
| `light_sensor_get_permissions() -> Result<Permission, PluginError>` | Current light-sensor permission. Granted when the OS does not prompt. |
| `light_sensor_request_permissions() -> Result<Permission, PluginError>` | Asks for light-sensor permission. Granted when the OS does not prompt. |
| `light_sensor_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the light-sensor update interval in milliseconds. |
| `light_sensor_add_listener() -> Result<Subscription, PluginError>` | Starts light-sensor updates and returns a subscription id. |
| `light_sensor_remove_subscription(id) -> Result<(), PluginError>` | Stops one light-sensor subscription. |
| `light_sensor_remove_all_listeners() -> Result<(), PluginError>` | Stops every light-sensor subscription. |
| `light_sensor_has_listeners() -> Result<bool, PluginError>` | Whether any light-sensor subscription is active. |
| `light_sensor_get_listener_count() -> Result<u32, PluginError>` | How many light-sensor subscriptions are active. |
| `light_sensor_take_updates() -> Result<Vec<LightMeasurement>, PluginError>` | Light samples since the last take, then clears them. |
| `device_motion_is_available() -> Result<bool, PluginError>` | Whether this device can report fused device motion. |
| `device_motion_get_permissions() -> Result<Permission, PluginError>` | Current device-motion permission. |
| `device_motion_request_permissions() -> Result<Permission, PluginError>` | Asks for device-motion permission. |
| `device_motion_set_update_interval(interval_ms) -> Result<(), PluginError>` | Sets the device-motion update interval in milliseconds. |
| `device_motion_add_listener() -> Result<Subscription, PluginError>` | Starts device-motion updates and returns a subscription id. |
| `device_motion_remove_subscription(id) -> Result<(), PluginError>` | Stops one device-motion subscription. |
| `device_motion_remove_all_listeners() -> Result<(), PluginError>` | Stops every device-motion subscription. |
| `device_motion_has_listeners() -> Result<bool, PluginError>` | Whether any device-motion subscription is active. |
| `device_motion_get_listener_count() -> Result<u32, PluginError>` | How many device-motion subscriptions are active. |
| `device_motion_take_updates() -> Result<Vec<DeviceMotionMeasurement>, PluginError>` | Device-motion samples since the last take, then clears them. |
| `pedometer_is_available() -> Result<bool, PluginError>` | Whether this device can count steps. |
| `pedometer_get_permissions() -> Result<Permission, PluginError>` | Current pedometer permission. |
| `pedometer_request_permissions() -> Result<Permission, PluginError>` | Asks for pedometer permission. |
| `pedometer_get_step_count(start, end) -> Result<PedometerResult, PluginError>` | Step count from `start` through `end`. Both are unix milliseconds. iOS only. |
| `pedometer_watch_step_count() -> Result<Subscription, PluginError>` | Starts step updates and returns a subscription id. Steps count from this call. |
| `pedometer_remove_subscription(id) -> Result<(), PluginError>` | Stops one pedometer watch. |
| `pedometer_take_updates() -> Result<Vec<PedometerResult>, PluginError>` | Step updates since the last take, then clears them. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:sensors`, then `@geeknative/sensors` on npm.
