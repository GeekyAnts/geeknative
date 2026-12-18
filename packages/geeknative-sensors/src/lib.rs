//! Device motion, pressure, light, and step count for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! Listeners cannot cross the bridge: `*_add_listener` and `pedometer_watch_step_count` return a
//! subscription id, and `*_take_updates` returns the readings since the last take.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::json;

/// Standard gravity, matching expo-sensors `DeviceMotion.Gravity` (`9.80665` m/s²).
pub const GRAVITY: f64 = 9.80665;

/// One accelerometer, gyroscope, or magnetometer sample. `timestamp` is seconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Vector3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub timestamp: f64,
}

/// Device attitude or rotation rate. Axes match expo-sensors `alpha`, `beta`, and `gamma`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rotation {
    pub alpha: f64,
    pub beta: f64,
    pub gamma: f64,
    pub timestamp: f64,
}

/// Barometer sample. `pressure` is hectopascals. `relative_altitude` is meters and iOS only.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BarometerMeasurement {
    pub pressure: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relative_altitude: Option<f64>,
    pub timestamp: f64,
}

/// Ambient light in lux. `timestamp` is seconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LightMeasurement {
    pub illuminance: f64,
    pub timestamp: f64,
}

/// One device-motion sample. Null fields are sensors the platform did not report.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DeviceMotionMeasurement {
    pub acceleration: Option<Vector3>,
    pub acceleration_including_gravity: Option<Vector3>,
    pub rotation: Option<Rotation>,
    pub rotation_rate: Option<Rotation>,
    pub interval: f64,
    /// `0` portrait, `90` right landscape, `180` upside down, `-90` left landscape.
    pub orientation: i32,
}

/// Step count for a range, or steps since `pedometer_watch_step_count` started.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PedometerResult {
    pub steps: f64,
}

/// Expo permission status.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionStatus {
    Granted,
    Denied,
    Undetermined,
}

/// `"never"`, or a unix timestamp in milliseconds when the grant expires.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PermissionExpires {
    Never(String),
    At(f64),
}

/// Expo permission response.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Permission {
    pub status: PermissionStatus,
    pub expires: PermissionExpires,
    pub granted: bool,
    pub can_ask_again: bool,
}

/// Subscription returned by `add_listener` and `pedometer_watch_step_count`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Subscription {
    pub id: String,
}

/// Desired gap between sensor updates, in milliseconds.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct UpdateInterval {
    pub interval_ms: f64,
}

/// Inclusive pedometer window. `start` and `end` are unix milliseconds.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct StepRange {
    pub start: f64,
    pub end: f64,
}

macro_rules! value_method {
    ($(#[$doc:meta])* $name:ident -> $ty:ty) => {
        $(#[$doc])*
        pub async fn $name() -> Result<$ty, PluginError> {
            invoke("sensors", stringify!($name), &json!({})).await
        }
    };
}

macro_rules! unit_method {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        pub async fn $name() -> Result<(), PluginError> {
            invoke("sensors", stringify!($name), &json!({})).await
        }
    };
}

macro_rules! interval_method {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        pub async fn $name(interval_ms: f64) -> Result<(), PluginError> {
            invoke(
                "sensors",
                stringify!($name),
                &UpdateInterval { interval_ms },
            )
            .await
        }
    };
}

macro_rules! remove_method {
    ($(#[$doc:meta])* $name:ident) => {
        $(#[$doc])*
        pub async fn $name(id: &str) -> Result<(), PluginError> {
            invoke("sensors", stringify!($name), &json!({ "id": id })).await
        }
    };
}

value_method! {
    /// Whether this device can report acceleration in g.
    accelerometer_is_available -> bool
}
value_method! {
    /// Current accelerometer permission. Granted when the OS does not prompt.
    accelerometer_get_permissions -> Permission
}
value_method! {
    /// Asks for accelerometer permission. Granted when the OS does not prompt.
    accelerometer_request_permissions -> Permission
}
interval_method! {
    /// Sets the accelerometer update interval in milliseconds.
    accelerometer_set_update_interval
}
value_method! {
    /// Starts accelerometer updates and returns a subscription id.
    accelerometer_add_listener -> Subscription
}
remove_method! {
    /// Stops one accelerometer subscription.
    accelerometer_remove_subscription
}
unit_method! {
    /// Stops every accelerometer subscription.
    accelerometer_remove_all_listeners
}
value_method! {
    /// Whether any accelerometer subscription is active.
    accelerometer_has_listeners -> bool
}
value_method! {
    /// How many accelerometer subscriptions are active.
    accelerometer_get_listener_count -> u32
}
value_method! {
    /// Accelerometer samples since the last take, then clears them.
    accelerometer_take_updates -> Vec<Vector3>
}

value_method! {
    /// Whether this device can report rotation rate in radians per second.
    gyroscope_is_available -> bool
}
value_method! {
    /// Current gyroscope permission. Granted when the OS does not prompt.
    gyroscope_get_permissions -> Permission
}
value_method! {
    /// Asks for gyroscope permission. Granted when the OS does not prompt.
    gyroscope_request_permissions -> Permission
}
interval_method! {
    /// Sets the gyroscope update interval in milliseconds.
    gyroscope_set_update_interval
}
value_method! {
    /// Starts gyroscope updates and returns a subscription id.
    gyroscope_add_listener -> Subscription
}
remove_method! {
    /// Stops one gyroscope subscription.
    gyroscope_remove_subscription
}
unit_method! {
    /// Stops every gyroscope subscription.
    gyroscope_remove_all_listeners
}
value_method! {
    /// Whether any gyroscope subscription is active.
    gyroscope_has_listeners -> bool
}
value_method! {
    /// How many gyroscope subscriptions are active.
    gyroscope_get_listener_count -> u32
}
value_method! {
    /// Gyroscope samples since the last take, then clears them.
    gyroscope_take_updates -> Vec<Vector3>
}

value_method! {
    /// Whether this device can report a calibrated magnetic field in microteslas.
    magnetometer_is_available -> bool
}
value_method! {
    /// Current magnetometer permission. Granted when the OS does not prompt.
    magnetometer_get_permissions -> Permission
}
value_method! {
    /// Asks for magnetometer permission. Granted when the OS does not prompt.
    magnetometer_request_permissions -> Permission
}
interval_method! {
    /// Sets the magnetometer update interval in milliseconds.
    magnetometer_set_update_interval
}
value_method! {
    /// Starts magnetometer updates and returns a subscription id.
    magnetometer_add_listener -> Subscription
}
remove_method! {
    /// Stops one magnetometer subscription.
    magnetometer_remove_subscription
}
unit_method! {
    /// Stops every magnetometer subscription.
    magnetometer_remove_all_listeners
}
value_method! {
    /// Whether any magnetometer subscription is active.
    magnetometer_has_listeners -> bool
}
value_method! {
    /// How many magnetometer subscriptions are active.
    magnetometer_get_listener_count -> u32
}
value_method! {
    /// Magnetometer samples since the last take, then clears them.
    magnetometer_take_updates -> Vec<Vector3>
}

value_method! {
    /// Whether this device can report an uncalibrated magnetic field in microteslas.
    magnetometer_uncalibrated_is_available -> bool
}
value_method! {
    /// Current uncalibrated-magnetometer permission. Granted when the OS does not prompt.
    magnetometer_uncalibrated_get_permissions -> Permission
}
value_method! {
    /// Asks for uncalibrated-magnetometer permission. Granted when the OS does not prompt.
    magnetometer_uncalibrated_request_permissions -> Permission
}
interval_method! {
    /// Sets the uncalibrated-magnetometer update interval in milliseconds.
    magnetometer_uncalibrated_set_update_interval
}
value_method! {
    /// Starts uncalibrated-magnetometer updates and returns a subscription id.
    magnetometer_uncalibrated_add_listener -> Subscription
}
remove_method! {
    /// Stops one uncalibrated-magnetometer subscription.
    magnetometer_uncalibrated_remove_subscription
}
unit_method! {
    /// Stops every uncalibrated-magnetometer subscription.
    magnetometer_uncalibrated_remove_all_listeners
}
value_method! {
    /// Whether any uncalibrated-magnetometer subscription is active.
    magnetometer_uncalibrated_has_listeners -> bool
}
value_method! {
    /// How many uncalibrated-magnetometer subscriptions are active.
    magnetometer_uncalibrated_get_listener_count -> u32
}
value_method! {
    /// Uncalibrated magnetometer samples since the last take, then clears them.
    magnetometer_uncalibrated_take_updates -> Vec<Vector3>
}

value_method! {
    /// Whether this device can report air pressure.
    barometer_is_available -> bool
}
value_method! {
    /// Current barometer permission. Granted when the OS does not prompt.
    barometer_get_permissions -> Permission
}
value_method! {
    /// Asks for barometer permission. Granted when the OS does not prompt.
    barometer_request_permissions -> Permission
}
interval_method! {
    /// Sets the barometer update interval in milliseconds.
    barometer_set_update_interval
}
value_method! {
    /// Starts barometer updates and returns a subscription id.
    barometer_add_listener -> Subscription
}
remove_method! {
    /// Stops one barometer subscription.
    barometer_remove_subscription
}
unit_method! {
    /// Stops every barometer subscription.
    barometer_remove_all_listeners
}
value_method! {
    /// Whether any barometer subscription is active.
    barometer_has_listeners -> bool
}
value_method! {
    /// How many barometer subscriptions are active.
    barometer_get_listener_count -> u32
}
value_method! {
    /// Barometer samples since the last take, then clears them.
    barometer_take_updates -> Vec<BarometerMeasurement>
}

value_method! {
    /// Whether this device can report ambient light in lux.
    light_sensor_is_available -> bool
}
value_method! {
    /// Current light-sensor permission. Granted when the OS does not prompt.
    light_sensor_get_permissions -> Permission
}
value_method! {
    /// Asks for light-sensor permission. Granted when the OS does not prompt.
    light_sensor_request_permissions -> Permission
}
interval_method! {
    /// Sets the light-sensor update interval in milliseconds.
    light_sensor_set_update_interval
}
value_method! {
    /// Starts light-sensor updates and returns a subscription id.
    light_sensor_add_listener -> Subscription
}
remove_method! {
    /// Stops one light-sensor subscription.
    light_sensor_remove_subscription
}
unit_method! {
    /// Stops every light-sensor subscription.
    light_sensor_remove_all_listeners
}
value_method! {
    /// Whether any light-sensor subscription is active.
    light_sensor_has_listeners -> bool
}
value_method! {
    /// How many light-sensor subscriptions are active.
    light_sensor_get_listener_count -> u32
}
value_method! {
    /// Light samples since the last take, then clears them.
    light_sensor_take_updates -> Vec<LightMeasurement>
}

value_method! {
    /// Whether this device can report fused device motion.
    device_motion_is_available -> bool
}
value_method! {
    /// Current device-motion permission.
    device_motion_get_permissions -> Permission
}
value_method! {
    /// Asks for device-motion permission.
    device_motion_request_permissions -> Permission
}
interval_method! {
    /// Sets the device-motion update interval in milliseconds.
    device_motion_set_update_interval
}
value_method! {
    /// Starts device-motion updates and returns a subscription id.
    device_motion_add_listener -> Subscription
}
remove_method! {
    /// Stops one device-motion subscription.
    device_motion_remove_subscription
}
unit_method! {
    /// Stops every device-motion subscription.
    device_motion_remove_all_listeners
}
value_method! {
    /// Whether any device-motion subscription is active.
    device_motion_has_listeners -> bool
}
value_method! {
    /// How many device-motion subscriptions are active.
    device_motion_get_listener_count -> u32
}
value_method! {
    /// Device-motion samples since the last take, then clears them.
    device_motion_take_updates -> Vec<DeviceMotionMeasurement>
}

value_method! {
    /// Whether this device can count steps.
    pedometer_is_available -> bool
}
value_method! {
    /// Current pedometer permission.
    pedometer_get_permissions -> Permission
}
value_method! {
    /// Asks for pedometer permission.
    pedometer_request_permissions -> Permission
}

/// Step count from `start` through `end`. Both are unix milliseconds. iOS only.
pub async fn pedometer_get_step_count(
    start: f64,
    end: f64,
) -> Result<PedometerResult, PluginError> {
    invoke(
        "sensors",
        "pedometer_get_step_count",
        &StepRange { start, end },
    )
    .await
}

value_method! {
    /// Starts step updates and returns a subscription id. Steps count from this call.
    pedometer_watch_step_count -> Subscription
}
remove_method! {
    /// Stops one pedometer watch.
    pedometer_remove_subscription
}
value_method! {
    /// Step updates since the last take, then clears them.
    pedometer_take_updates -> Vec<PedometerResult>
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};

    #[tokio::test]
    async fn set_update_interval_sends_interval_ms() {
        install_mock_plugin("sensors", |method, payload| {
            assert_eq!(method, "accelerometer_set_update_interval");
            assert_eq!(payload, r#"{"interval_ms":16.0}"#);
            Ok(serde_json::Value::Null)
        });
        accelerometer_set_update_interval(16.0).await.unwrap();
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn get_step_count_sends_start_and_end() {
        install_mock_plugin("sensors", |method, payload| {
            assert_eq!(method, "pedometer_get_step_count");
            assert_eq!(payload, r#"{"start":1.0,"end":2.0}"#);
            Ok(json!({ "steps": 12.0 }))
        });
        let result = pedometer_get_step_count(1.0, 2.0).await.unwrap();
        assert_eq!(result.steps, 12.0);
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn take_updates_reads_the_sample() {
        install_mock_plugin("sensors", |method, payload| {
            assert_eq!(method, "accelerometer_take_updates");
            assert_eq!(payload, "{}");
            Ok(json!([{ "x": 0.1, "y": -0.2, "z": 0.9, "timestamp": 1.5 }]))
        });
        let samples = accelerometer_take_updates().await.unwrap();
        assert_eq!(samples.len(), 1);
        assert_eq!(samples[0].x, 0.1);
        assert_eq!(samples[0].y, -0.2);
        assert_eq!(samples[0].z, 0.9);
        assert_eq!(samples[0].timestamp, 1.5);
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        install_mock_plugin("sensors", |_method, _payload| {
            Err((
                "permission_denied".to_string(),
                "Motion permission was denied.".to_string(),
            ))
        });
        let error = device_motion_add_listener().await.unwrap_err();
        assert_eq!(error.sdk, "sensors");
        assert_eq!(error.code, "permission_denied");
        assert_eq!(error.message, "Motion permission was denied.");
        clear_mock_plugins();
    }

    #[tokio::test]
    async fn a_missing_host_is_not_installed() {
        clear_mock_plugins();
        let error = accelerometer_is_available().await.unwrap_err();
        assert_eq!(error.sdk, "sensors");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_invalid_response() {
        install_mock_plugin("sensors", |_method, _payload| Ok(json!("nope")));
        let error = accelerometer_is_available().await.unwrap_err();
        assert_eq!(error.sdk, "sensors");
        assert_eq!(error.code, "invalid_response");
        clear_mock_plugins();
    }
}
