//! Typed foreground location SDK for `logic/src/lib.rs`.
//!
//! Calls the registered `"location"` native plugin on Web (`navigator.geolocation`),
//! iOS (`CoreLocation`), and Android (`LocationManager`) through `geeknative-sdk-core`,
//! and validates every coordinate fix in Rust before returning it to application logic.

use geeknative_sdk_core::{invoke_raw, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const SDK_ID: &str = "location";
pub const VERSION: &str = "0.1.0";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LocationAccuracy {
    High,
    Balanced,
    Low,
    Lowest,
}

impl LocationAccuracy {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::High => "high",
            Self::Balanced => "balanced",
            Self::Low => "low",
            Self::Lowest => "lowest",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PermissionStatus {
    Granted,
    Denied,
    Restricted,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocationPermission {
    pub status: PermissionStatus,
    pub granted: bool,
    pub precise: bool,
    pub can_ask_again: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocationOptions {
    pub accuracy: LocationAccuracy,
    pub timeout_ms: u64,
    pub maximum_age_ms: u64,
    pub distance_interval: f64,
}

impl Default for LocationOptions {
    fn default() -> Self {
        Self {
            accuracy: LocationAccuracy::Balanced,
            timeout_ms: 15_000,
            maximum_age_ms: 0,
            distance_interval: 0.0,
        }
    }
}

impl LocationOptions {
    pub fn high() -> Self {
        Self {
            accuracy: LocationAccuracy::High,
            ..Self::default()
        }
    }

    pub fn balanced() -> Self {
        Self::default()
    }

    pub fn low() -> Self {
        Self {
            accuracy: LocationAccuracy::Low,
            ..Self::default()
        }
    }

    pub fn lowest() -> Self {
        Self {
            accuracy: LocationAccuracy::Lowest,
            ..Self::default()
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeoLocation {
    pub latitude: f64,
    pub longitude: f64,
    pub accuracy: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub altitude: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub altitude_accuracy: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speed: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading: Option<f64>,
    pub timestamp: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum LocationErrorCode {
    PermissionDenied,
    PermissionRestricted,
    LocationServicesDisabled,
    ProviderUnavailable,
    Timeout,
    LocationUnavailable,
    InvalidConfiguration,
    InvalidLocation,
    RequestCancelled,
    NotInstalled,
    Internal,
}

impl LocationErrorCode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::PermissionDenied => "permission_denied",
            Self::PermissionRestricted => "permission_restricted",
            Self::LocationServicesDisabled => "location_services_disabled",
            Self::ProviderUnavailable => "provider_unavailable",
            Self::Timeout => "timeout",
            Self::LocationUnavailable => "location_unavailable",
            Self::InvalidConfiguration => "invalid_configuration",
            Self::InvalidLocation => "invalid_location",
            Self::RequestCancelled => "request_cancelled",
            Self::NotInstalled => "not_installed",
            Self::Internal => "internal",
        }
    }

    pub fn from_code(code: &str) -> Self {
        match code {
            "permission_denied" => Self::PermissionDenied,
            "permission_restricted" => Self::PermissionRestricted,
            "location_services_disabled" => Self::LocationServicesDisabled,
            "provider_unavailable" => Self::ProviderUnavailable,
            "timeout" => Self::Timeout,
            "location_unavailable" => Self::LocationUnavailable,
            "invalid_configuration" => Self::InvalidConfiguration,
            "invalid_location" => Self::InvalidLocation,
            "request_cancelled" => Self::RequestCancelled,
            "not_installed" => Self::NotInstalled,
            _ => Self::Internal,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocationError {
    pub code: LocationErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl LocationError {
    pub fn new(code: LocationErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
        }
    }

    pub fn with_detail(
        code: LocationErrorCode,
        message: impl Into<String>,
        detail: impl Into<String>,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            detail: Some(detail.into()),
        }
    }
}

impl std::fmt::Display for LocationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.detail {
            Some(d) if !d.is_empty() => write!(f, "{} ({}): {d}", self.message, self.code.as_str()),
            _ => write!(f, "{} ({})", self.message, self.code.as_str()),
        }
    }
}

impl std::error::Error for LocationError {}

impl From<PluginError> for LocationError {
    fn from(err: PluginError) -> Self {
        Self {
            code: LocationErrorCode::from_code(&err.code),
            message: err.message,
            detail: err.detail,
        }
    }
}

/// Reads the current foreground location permission without prompting the user.
pub async fn get_permission() -> Result<LocationPermission, LocationError> {
    let raw = invoke_raw(SDK_ID, "getPermission", "{}").await?;
    parse_permission(&raw)
}

/// Checks foreground location permission and prompts the user if not yet determined.
pub async fn request_permission(precise: bool) -> Result<LocationPermission, LocationError> {
    let payload = json!({ "precise": precise }).to_string();
    let raw = invoke_raw(SDK_ID, "requestPermission", &payload).await?;
    parse_permission(&raw)
}

/// Requests one foreground location fix from the platform's native Location SDK.
pub async fn get_current_location(options: LocationOptions) -> Result<GeoLocation, LocationError> {
    validate_options(&options)?;
    let payload = json!({
        "accuracy": options.accuracy.as_str(),
        "timeoutMs": options.timeout_ms,
        "maximumAgeMs": options.maximum_age_ms,
        "distanceInterval": options.distance_interval,
    })
    .to_string();
    let raw = invoke_raw(SDK_ID, "getCurrentLocation", &payload).await?;
    parse_fix(&raw)
}

/// Reads the platform's cached last-known foreground fix, or `None` when none is available.
pub async fn get_last_known_location() -> Result<Option<GeoLocation>, LocationError> {
    match invoke_raw(SDK_ID, "getLastKnownLocation", "{}").await {
        Ok(Value::Null) => Ok(None),
        Ok(raw) => Ok(Some(parse_fix(&raw)?)),
        Err(err) if err.code == "location_unavailable" => Ok(None),
        Err(err) => Err(err.into()),
    }
}

fn validate_options(options: &LocationOptions) -> Result<(), LocationError> {
    if options.timeout_ms == 0 {
        return Err(LocationError::new(
            LocationErrorCode::InvalidConfiguration,
            "timeoutMs must be greater than zero",
        ));
    }
    if !options.distance_interval.is_finite() || options.distance_interval < 0.0 {
        return Err(LocationError::new(
            LocationErrorCode::InvalidConfiguration,
            "distanceInterval must be a non-negative finite number",
        ));
    }
    Ok(())
}

fn parse_permission(raw: &Value) -> Result<LocationPermission, LocationError> {
    let status_str = raw
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or_else(|| {
            if raw.get("restricted").and_then(Value::as_bool) == Some(true) {
                "restricted"
            } else if raw.get("granted").and_then(Value::as_bool) == Some(true) {
                "granted"
            } else {
                "denied"
            }
        });
    let status = match status_str {
        "granted" => PermissionStatus::Granted,
        "restricted" => PermissionStatus::Restricted,
        "denied" => PermissionStatus::Denied,
        other => {
            return Err(LocationError::with_detail(
                LocationErrorCode::Internal,
                "unsupported permission status",
                other,
            ))
        }
    };
    let granted = status == PermissionStatus::Granted;
    let precise = granted && raw.get("precise").and_then(Value::as_bool).unwrap_or(false);
    let can_ask_again = match status {
        PermissionStatus::Granted => true,
        PermissionStatus::Restricted => false,
        PermissionStatus::Denied => raw.get("canAskAgain").and_then(Value::as_bool).unwrap_or(false),
    };
    Ok(LocationPermission {
        status,
        granted,
        precise,
        can_ask_again,
    })
}

fn parse_fix(raw: &Value) -> Result<GeoLocation, LocationError> {
    let latitude = finite_field(raw, "latitude")?;
    if !(-90.0..=90.0).contains(&latitude) {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "latitude out of range [-90, 90]",
        ));
    }
    let longitude = finite_field(raw, "longitude")?;
    if !(-180.0..=180.0).contains(&longitude) {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "longitude out of range [-180, 180]",
        ));
    }
    let accuracy = finite_field(raw, "accuracy")?;
    if accuracy < 0.0 {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "accuracy must be non-negative",
        ));
    }
    let timestamp = raw
        .get("timestamp")
        .and_then(|v| v.as_u64().or_else(|| v.as_f64().filter(|n| *n > 0.0 && n.is_finite()).map(|n| n as u64)))
        .unwrap_or(0);
    if timestamp == 0 {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "timestamp must be positive",
        ));
    }
    let altitude = optional_finite(raw, "altitude")?;
    let altitude_accuracy = optional_finite(raw, "altitudeAccuracy")?;
    if altitude_accuracy.is_some_and(|v| v < 0.0) {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "altitudeAccuracy must be non-negative",
        ));
    }
    let speed = optional_finite(raw, "speed")?;
    if speed.is_some_and(|v| v < 0.0) {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "speed must be non-negative",
        ));
    }
    let heading = optional_finite(raw, "heading")?;
    if heading.is_some_and(|v| !(0.0..=360.0).contains(&v)) {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            "heading must be in [0, 360]",
        ));
    }
    let source = raw
        .get("source")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    Ok(GeoLocation {
        latitude,
        longitude,
        accuracy,
        altitude,
        altitude_accuracy,
        speed,
        heading,
        timestamp,
        source,
    })
}

fn finite_field(raw: &Value, key: &str) -> Result<f64, LocationError> {
    let val = raw.get(key).and_then(Value::as_f64).ok_or_else(|| {
        LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            format!("{key} is required"),
        )
    })?;
    if !val.is_finite() {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            format!("{key} must be finite"),
        ));
    }
    Ok(val)
}

fn optional_finite(raw: &Value, key: &str) -> Result<Option<f64>, LocationError> {
    let Some(field) = raw.get(key) else {
        return Ok(None);
    };
    if field.is_null() {
        return Ok(None);
    }
    let val = field.as_f64().ok_or_else(|| {
        LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            format!("{key} must be a number"),
        )
    })?;
    if !val.is_finite() {
        return Err(LocationError::with_detail(
            LocationErrorCode::InvalidLocation,
            "location result failed validation",
            format!("{key} must be finite"),
        ));
    }
    Ok(Some(val))
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use std::future::Future;
    use std::pin::pin;
    use std::task::{Context, Poll, RawWaker, RawWakerVTable, Waker};

    fn block_on<F: Future>(future: F) -> F::Output {
        fn raw_waker() -> RawWaker {
            fn no_op(_: *const ()) {}
            fn clone(_: *const ()) -> RawWaker {
                raw_waker()
            }
            static VTABLE: RawWakerVTable = RawWakerVTable::new(clone, no_op, no_op, no_op);
            RawWaker::new(std::ptr::null(), &VTABLE)
        }
        let waker = unsafe { Waker::from_raw(raw_waker()) };
        let mut cx = Context::from_waker(&waker);
        let mut future = pin!(future);
        loop {
            match future.as_mut().poll(&mut cx) {
                Poll::Ready(val) => return val,
                Poll::Pending => std::thread::yield_now(),
            }
        }
    }

    #[test]
    fn permission_and_current_location_round_trip() {
        clear_mock_plugins();
        install_mock_plugin("location", |method, payload| match method {
            "requestPermission" => {
                let parsed: Value = serde_json::from_str(payload).unwrap();
                assert_eq!(parsed["precise"], true);
                Ok(json!({
                    "status": "granted",
                    "precise": true,
                    "canAskAgain": true
                }))
            }
            "getCurrentLocation" => {
                let parsed: Value = serde_json::from_str(payload).unwrap();
                assert_eq!(parsed["accuracy"], "high");
                Ok(json!({
                    "latitude": 12.9716,
                    "longitude": 77.5946,
                    "accuracy": 4.5,
                    "timestamp": 1_700_000_000_000_u64,
                    "source": "gps"
                }))
            }
            _ => Err(("internal".into(), "unexpected method".into())),
        });

        let perm = block_on(request_permission(true)).unwrap();
        assert!(perm.granted);
        assert!(perm.precise);
        assert_eq!(perm.status, PermissionStatus::Granted);

        let fix = block_on(get_current_location(LocationOptions::high())).unwrap();
        assert_eq!(fix.latitude, 12.9716);
        assert_eq!(fix.longitude, 77.5946);
        assert_eq!(fix.accuracy, 4.5);
        assert_eq!(fix.source.as_deref(), Some("gps"));
        clear_mock_plugins();
    }

    #[test]
    fn validates_options_and_rejects_bad_coordinates_or_denied_permission() {
        clear_mock_plugins();
        let bad_opts = LocationOptions {
            timeout_ms: 0,
            ..LocationOptions::default()
        };
        assert_eq!(
            block_on(get_current_location(bad_opts)).unwrap_err().code,
            LocationErrorCode::InvalidConfiguration
        );

        install_mock_plugin("location", |method, _| match method {
            "requestPermission" => Ok(json!({
                "status": "denied",
                "precise": false,
                "canAskAgain": false
            })),
            "getCurrentLocation" => Ok(json!({
                "latitude": 105.0,
                "longitude": 77.0,
                "accuracy": 5.0,
                "timestamp": 1_700_000_000_000_u64
            })),
            "getLastKnownLocation" => Err(("location_unavailable".into(), "no cache".into())),
            _ => Err(("internal".into(), "unexpected".into())),
        });

        let perm = block_on(request_permission(true)).unwrap();
        assert!(!perm.granted);
        assert_eq!(perm.status, PermissionStatus::Denied);
        assert!(!perm.can_ask_again);

        let invalid = block_on(get_current_location(LocationOptions::balanced())).unwrap_err();
        assert_eq!(invalid.code, LocationErrorCode::InvalidLocation);

        let none_cached = block_on(get_last_known_location()).unwrap();
        assert_eq!(none_cached, None);
        clear_mock_plugins();
    }
}
