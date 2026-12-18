//! Locale and calendar settings for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};

/// `ltr` or `rtl`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextDirection {
    Ltr,
    Rtl,
}

/// `metric`, `us`, or `uk`. Null on web.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MeasurementSystem {
    Metric,
    Us,
    Uk,
}

/// `celsius` or `fahrenheit`. Null when the region is unknown.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TemperatureUnit {
    Celsius,
    Fahrenheit,
}

/// One user locale, in the order the device lists them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Locale {
    pub language_tag: String,
    pub language_code: Option<String>,
    pub language_script_code: Option<String>,
    pub region_code: Option<String>,
    pub language_region_code: Option<String>,
    pub currency_code: Option<String>,
    pub currency_symbol: Option<String>,
    pub language_currency_code: Option<String>,
    pub language_currency_symbol: Option<String>,
    pub decimal_separator: Option<String>,
    pub digit_grouping_separator: Option<String>,
    pub text_direction: TextDirection,
    pub measurement_system: Option<MeasurementSystem>,
    pub temperature_unit: Option<TemperatureUnit>,
}

/// One preferred calendar. Hosts return a single entry.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Calendar {
    pub calendar: Option<String>,
    pub time_zone: Option<String>,
    pub uses_24hour_clock: Option<bool>,
    pub first_weekday: Option<u8>,
}

/// User locales in preference order. At least one. Web currency and measurement fields are null.
pub async fn get_locales() -> Result<Vec<Locale>, PluginError> {
    invoke("localization", "get_locales", &serde_json::json!({})).await
}

/// Preferred calendars. One entry: calendar id, time zone, 24-hour clock, and first weekday.
pub async fn get_calendars() -> Result<Vec<Calendar>, PluginError> {
    invoke("localization", "get_calendars", &serde_json::json!({})).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct MockGuard;

    impl MockGuard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }

    impl Drop for MockGuard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    #[tokio::test]
    async fn get_locales_sends_an_empty_payload_and_returns_locales() {
        let _guard = MockGuard::install();
        install_mock_plugin("localization", |method, payload| {
            assert_eq!(method, "get_locales");
            assert_eq!(payload, "{}");
            Ok(json!([{
                "language_tag": "pl-PL",
                "language_code": "pl",
                "language_script_code": null,
                "region_code": "PL",
                "language_region_code": "PL",
                "currency_code": "PLN",
                "currency_symbol": "zł",
                "language_currency_code": "PLN",
                "language_currency_symbol": "zł",
                "decimal_separator": ",",
                "digit_grouping_separator": " ",
                "text_direction": "ltr",
                "measurement_system": "metric",
                "temperature_unit": "celsius"
            }]))
        });
        let locales = get_locales().await.unwrap();
        assert_eq!(locales.len(), 1);
        assert_eq!(locales[0].language_tag, "pl-PL");
        assert_eq!(locales[0].language_code.as_deref(), Some("pl"));
        assert_eq!(locales[0].region_code.as_deref(), Some("PL"));
        assert_eq!(locales[0].currency_code.as_deref(), Some("PLN"));
        assert_eq!(locales[0].currency_symbol.as_deref(), Some("zł"));
        assert_eq!(locales[0].decimal_separator.as_deref(), Some(","));
        assert_eq!(locales[0].digit_grouping_separator.as_deref(), Some(" "));
        assert_eq!(locales[0].text_direction, TextDirection::Ltr);
        assert_eq!(locales[0].measurement_system, Some(MeasurementSystem::Metric));
        assert_eq!(locales[0].temperature_unit, Some(TemperatureUnit::Celsius));
        assert!(locales[0].language_script_code.is_none());
    }

    #[tokio::test]
    async fn get_calendars_sends_an_empty_payload_and_returns_calendars() {
        let _guard = MockGuard::install();
        install_mock_plugin("localization", |method, payload| {
            assert_eq!(method, "get_calendars");
            assert_eq!(payload, "{}");
            Ok(json!([{
                "calendar": "gregory",
                "time_zone": "Europe/Warsaw",
                "uses_24hour_clock": true,
                "first_weekday": 1
            }]))
        });
        let calendars = get_calendars().await.unwrap();
        assert_eq!(
            calendars,
            vec![Calendar {
                calendar: Some("gregory".to_string()),
                time_zone: Some("Europe/Warsaw".to_string()),
                uses_24hour_clock: Some(true),
                first_weekday: Some(1),
            }]
        );
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = MockGuard::install();
        install_mock_plugin("localization", |_method, _payload| {
            Err(("unavailable".into(), "Locale settings are unavailable".into()))
        });
        let error = get_locales().await.unwrap_err();
        assert_eq!(error.sdk, "localization");
        assert_eq!(error.code, "unavailable");
        assert_eq!(error.message, "Locale settings are unavailable");
    }

    #[tokio::test]
    async fn a_missing_host_is_not_installed() {
        let _guard = MockGuard::install();
        let error = get_calendars().await.unwrap_err();
        assert_eq!(error.sdk, "localization");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_an_invalid_response() {
        let _guard = MockGuard::install();
        install_mock_plugin("localization", |_method, _payload| Ok(json!("yes")));
        let error = get_locales().await.unwrap_err();
        assert_eq!(error.sdk, "localization");
        assert_eq!(error.code, "invalid_response");
    }
}
