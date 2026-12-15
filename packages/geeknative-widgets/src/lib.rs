//! Home screen widgets, Live Activities, and custom notifications for geeknative apps.
//!
//! These functions run in the app's `logic` crate. Cargo links this crate into `liblogic`.
//! The device call goes through `geeknative-sdk-core`, which the app and this crate both depend on.
//! Native widget UIs render with SwiftUI + WidgetKit on iOS and Jetpack Glance Compose App Widgets on Android.

use geeknative_sdk_core::{invoke, PluginError};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// One scheduled widget update. `date` is unix milliseconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TimelineEntry {
    pub date: i64,
    pub props: Value,
}

/// One choice for a dynamic widget configuration enum.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConfigurationOption {
    pub name: String,
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
}

/// One widget instance currently placed on the user's Home Screen or Lock Screen.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlacedWidget {
    pub name: String,
    pub family: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub widget_id: Option<i32>,
}

/// An interaction recorded when the user taps an interactive control inside a widget or custom notification.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct UserInteractionEvent {
    pub source: String,
    pub target: String,
    pub timestamp: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub props: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notification_id: Option<String>,
}

/// How soon the system removes an ended Live Activity.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum DismissalPolicy {
    After { after: i64 },
    Named(String),
}

/// A running Live Activity. `id` is the ActivityKit identifier.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LiveActivity {
    pub id: String,
}

/// Presentation options for an Android custom notification.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotificationOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alert_only_once: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_cancel: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ongoing: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub small_icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout_after: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

/// An active custom notification and the props it is showing.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CustomNotification {
    pub id: String,
    pub props: Value,
}

#[derive(Serialize)]
struct NamePayload<'a> {
    name: &'a str,
}

#[derive(Serialize)]
struct OptionalNamePayload<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<&'a str>,
}

#[derive(Serialize)]
struct CreateWidget<'a> {
    name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    initial_props: Option<&'a Value>,
}

#[derive(Serialize)]
struct SnapshotPayload<'a> {
    name: &'a str,
    props: &'a Value,
}

#[derive(Serialize)]
struct TimelinePayload<'a> {
    name: &'a str,
    entries: &'a [TimelineEntry],
}

#[derive(Serialize)]
struct ConfigPayload<'a> {
    name: &'a str,
    parameter_name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<&'a [ConfigurationOption]>,
}

#[derive(Serialize)]
struct StartPayload<'a> {
    name: &'a str,
    props: &'a Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stale_date: Option<i64>,
}

#[derive(Serialize)]
struct UpdatePayload<'a> {
    id: &'a str,
    props: &'a Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    stale_date: Option<i64>,
}

#[derive(Serialize)]
struct EndPayload<'a> {
    id: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    dismissal_policy: Option<&'a DismissalPolicy>,
    #[serde(skip_serializing_if = "Option::is_none")]
    props: Option<&'a Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    content_date: Option<i64>,
}

#[derive(Serialize)]
struct IdPayload<'a> {
    id: &'a str,
}

#[derive(Serialize)]
struct PostPayload<'a> {
    name: &'a str,
    props: &'a Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<&'a NotificationOptions>,
}

#[derive(Serialize)]
struct GetPayload<'a> {
    name: &'a str,
    id: &'a str,
}

#[derive(Serialize)]
struct UpdateNotification<'a> {
    id: &'a str,
    props: &'a Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<&'a NotificationOptions>,
}

/// Registers widget `name` and optional `initial_props` in the shared widget store.
pub async fn create_widget(name: &str, initial_props: Option<&Value>) -> Result<(), PluginError> {
    invoke("widgets", "create_widget", &CreateWidget { name, initial_props }).await
}

/// Reloads widget `name` so the system redraws it immediately.
pub async fn reload(name: &str) -> Result<(), PluginError> {
    invoke("widgets", "reload", &NamePayload { name }).await
}

/// Reloads every widget owned by this application.
pub async fn reload_all() -> Result<(), PluginError> {
    invoke("widgets", "reload_all", &serde_json::json!({})).await
}

/// Shows `props` immediately and reloads the widget. Needs `create_widget` first.
pub async fn update_snapshot(name: &str, props: &Value) -> Result<(), PluginError> {
    invoke("widgets", "update_snapshot", &SnapshotPayload { name, props }).await
}

/// Reads the currently active props for widget `name` (active timeline entry, snapshot, or `initial_props`),
/// including updates made directly by interactive buttons/toggles on the Home Screen widget.
pub async fn get_snapshot(name: &str) -> Result<Option<Value>, PluginError> {
    invoke("widgets", "get_snapshot", &NamePayload { name }).await
}

/// Schedules `entries` and reloads the widget on iOS (WidgetKit timeline) and Android (scheduled AppWidget timeline).
/// Web returns `unavailable`.
pub async fn update_timeline(name: &str, entries: &[TimelineEntry]) -> Result<(), PluginError> {
    invoke("widgets", "update_timeline", &TimelinePayload { name, entries }).await
}

/// Timeline entries scheduled for `name`, including past and future ones. Web returns `unavailable`.
pub async fn get_timeline(name: &str) -> Result<Vec<TimelineEntry>, PluginError> {
    invoke("widgets", "get_timeline", &NamePayload { name }).await
}

/// Widgets currently placed on the user's Home Screen or Lock Screen. Pass `Some(name)` to filter to one kind.
pub async fn get_placed_widgets(name: Option<&str>) -> Result<Vec<PlacedWidget>, PluginError> {
    invoke("widgets", "get_placed_widgets", &OptionalNamePayload { name }).await
}

/// Whether the current launcher supports requesting to pin a widget from inside the app (Android 8.0+).
/// Returns `false` on iOS (where widgets are added from the native Home Screen picker).
pub async fn is_pin_widget_supported() -> Result<bool, PluginError> {
    invoke("widgets", "is_pin_widget_supported", &serde_json::json!({})).await
}

/// Asks the system launcher to present its "Add to Home Screen" pin sheet for widget `name` on Android.
/// Returns `unavailable` on iOS and web.
pub async fn request_pin_widget(name: &str) -> Result<bool, PluginError> {
    invoke("widgets", "request_pin_widget", &NamePayload { name }).await
}

/// Drains and returns user interactions triggered by interactive controls on widgets or custom notifications.
pub async fn take_user_interactions() -> Result<Vec<UserInteractionEvent>, PluginError> {
    invoke("widgets", "take_user_interactions", &serde_json::json!({})).await
}

/// Replaces runtime enum options for `parameter_name`. Omit `options` to clear them.
pub async fn set_configuration_parameter_enum(
    name: &str,
    parameter_name: &str,
    options: Option<&[ConfigurationOption]>,
) -> Result<(), PluginError> {
    invoke(
        "widgets",
        "set_configuration_parameter_enum",
        &ConfigPayload { name, parameter_name, options },
    )
    .await
}

/// Shared `file://` directory for widget images, or null when no app group is configured on iOS.
pub async fn widgets_directory() -> Result<Option<String>, PluginError> {
    invoke("widgets", "widgets_directory", &serde_json::json!({})).await
}

/// Registers a Live Activity factory named `name`. Android and web return `unavailable`.
pub async fn create_live_activity(name: &str) -> Result<(), PluginError> {
    invoke("widgets", "create_live_activity", &NamePayload { name }).await
}

/// Whether the user allows this app to start Live Activities.
pub async fn are_activities_enabled() -> Result<bool, PluginError> {
    invoke("widgets", "are_activities_enabled", &serde_json::json!({})).await
}

/// Starts a Live Activity and returns its id. Disabled activities return `not_allowed`.
pub async fn start(
    name: &str,
    props: &Value,
    url: Option<&str>,
    stale_date: Option<i64>,
) -> Result<LiveActivity, PluginError> {
    invoke("widgets", "start", &StartPayload { name, props, url, stale_date }).await
}

/// Active Live Activities for `name`.
pub async fn get_instances(name: &str) -> Result<Vec<LiveActivity>, PluginError> {
    invoke("widgets", "get_instances", &NamePayload { name }).await
}

/// Updates Live Activity `id`. `stale_date` is when the system may mark it stale.
pub async fn update(id: &str, props: &Value, stale_date: Option<i64>) -> Result<(), PluginError> {
    invoke("widgets", "update", &UpdatePayload { id, props, stale_date }).await
}

/// Ends Live Activity `id`. An older `content_date` is ignored. A missing id returns `not_found`.
pub async fn end(
    id: &str,
    dismissal_policy: Option<&DismissalPolicy>,
    props: Option<&Value>,
    content_date: Option<i64>,
) -> Result<(), PluginError> {
    invoke(
        "widgets",
        "end",
        &EndPayload { id, dismissal_policy, props, content_date },
    )
    .await
}

/// ActivityKit identifier for Live Activity `id`.
pub async fn get_id(id: &str) -> Result<String, PluginError> {
    invoke("widgets", "get_id", &IdPayload { id }).await
}

/// Push token for Live Activity `id`, or null when push is off or the token is not ready.
pub async fn get_push_token(id: &str) -> Result<Option<String>, PluginError> {
    invoke("widgets", "get_push_token", &IdPayload { id }).await
}

/// Registers a custom notification layout named `name`. iOS and web return `unavailable`.
pub async fn create_custom_notification(name: &str) -> Result<(), PluginError> {
    invoke("widgets", "create_custom_notification", &NamePayload { name }).await
}

/// Posts a custom notification. Missing `POST_NOTIFICATIONS` returns `permission_denied`.
pub async fn post(
    name: &str,
    props: &Value,
    options: Option<&NotificationOptions>,
) -> Result<CustomNotification, PluginError> {
    invoke("widgets", "post", &PostPayload { name, props, options }).await
}

/// Active notification `id` for layout `name`, or null when it is gone.
pub async fn get(name: &str, id: &str) -> Result<Option<CustomNotification>, PluginError> {
    invoke("widgets", "get", &GetPayload { name, id }).await
}

/// Active notifications posted with layout `name`.
pub async fn get_active(name: &str) -> Result<Vec<CustomNotification>, PluginError> {
    invoke("widgets", "get_active", &NamePayload { name }).await
}

/// Props currently shown by notification `id`. A dismissed notification returns `not_found`.
pub async fn get_props(id: &str) -> Result<Value, PluginError> {
    invoke("widgets", "get_props", &IdPayload { id }).await
}

/// Replaces the props of notification `id`. Omitted options keep their previous values.
pub async fn update_notification(
    id: &str,
    props: &Value,
    options: Option<&NotificationOptions>,
) -> Result<(), PluginError> {
    invoke("widgets", "update_notification", &UpdateNotification { id, props, options }).await
}

/// Removes notification `id` from the shade.
pub async fn cancel(id: &str) -> Result<(), PluginError> {
    invoke("widgets", "cancel", &IdPayload { id }).await
}

/// Removes every active notification posted with layout `name`.
pub async fn cancel_all(name: &str) -> Result<(), PluginError> {
    invoke("widgets", "cancel_all", &NamePayload { name }).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use geeknative_sdk_core::{clear_mock_plugins, install_mock_plugin};
    use serde_json::json;

    struct Guard;
    impl Guard {
        fn install() -> Self {
            clear_mock_plugins();
            Self
        }
    }
    impl Drop for Guard {
        fn drop(&mut self) {
            clear_mock_plugins();
        }
    }

    #[tokio::test]
    async fn update_timeline_sends_name_date_and_props() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |method, payload| {
            assert_eq!(method, "update_timeline");
            let body: Value = serde_json::from_str(payload).unwrap();
            assert_eq!(body["name"], "Weather");
            assert_eq!(body["entries"][0]["date"], 1_700_000_000_000i64);
            assert_eq!(body["entries"][0]["props"]["count"], 1);
            assert!(body.get("subtitle").is_none());
            Ok(json!(null))
        });
        update_timeline(
            "Weather",
            &[TimelineEntry {
                date: 1_700_000_000_000,
                props: json!({ "count": 1 }),
            }],
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn snapshot_interactions_and_placement_round_trip() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |method, payload| {
            let body: Value = serde_json::from_str(payload).unwrap();
            match method {
                "get_snapshot" => {
                    assert_eq!(body["name"], "Counter");
                    Ok(json!({ "count": 4 }))
                }
                "take_user_interactions" => Ok(json!([
                    {
                        "source": "Counter",
                        "target": "increment",
                        "timestamp": 1_700_000_000_500i64,
                        "props": { "count": 4 }
                    }
                ])),
                "get_placed_widgets" => {
                    assert_eq!(body["name"], "Counter");
                    Ok(json!([
                        { "name": "Counter", "family": "systemSmall" }
                    ]))
                }
                "is_pin_widget_supported" => Ok(json!(true)),
                "request_pin_widget" => {
                    assert_eq!(body["name"], "Counter");
                    Ok(json!(true))
                }
                "reload_all" => Ok(json!(null)),
                other => panic!("unexpected method {other}"),
            }
        });

        let snap = get_snapshot("Counter").await.unwrap().unwrap();
        assert_eq!(snap["count"], 4);

        let interactions = take_user_interactions().await.unwrap();
        assert_eq!(interactions.len(), 1);
        assert_eq!(interactions[0].source, "Counter");
        assert_eq!(interactions[0].target, "increment");
        assert_eq!(interactions[0].props.as_ref().unwrap()["count"], 4);

        let placed = get_placed_widgets(Some("Counter")).await.unwrap();
        assert_eq!(placed.len(), 1);
        assert_eq!(placed[0].family, "systemSmall");

        assert!(is_pin_widget_supported().await.unwrap());
        assert!(request_pin_widget("Counter").await.unwrap());
        reload_all().await.unwrap();
    }

    #[tokio::test]
    async fn start_and_end_keep_optional_fields() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |method, payload| {
            let body: Value = serde_json::from_str(payload).unwrap();
            match method {
                "start" => {
                    assert_eq!(body["name"], "Delivery");
                    assert_eq!(body["props"]["eta_minutes"], 15);
                    assert_eq!(body["url"], "myapp://deliveries/12345");
                    assert_eq!(body["stale_date"], 1_700_000_100_000i64);
                    Ok(json!({ "id": "activity-1" }))
                }
                "end" => {
                    assert_eq!(body["id"], "activity-1");
                    assert_eq!(body["dismissal_policy"]["after"], 1_700_000_200_000i64);
                    assert_eq!(body["props"]["status"], "Delivered");
                    assert_eq!(body["content_date"], 1_700_000_150_000i64);
                    Ok(json!(null))
                }
                other => panic!("unexpected method {other}"),
            }
        });
        let started = start(
            "Delivery",
            &json!({ "eta_minutes": 15 }),
            Some("myapp://deliveries/12345"),
            Some(1_700_000_100_000),
        )
        .await
        .unwrap();
        assert_eq!(started.id, "activity-1");
        end(
            "activity-1",
            Some(&DismissalPolicy::After { after: 1_700_000_200_000 }),
            Some(&json!({ "status": "Delivered" })),
            Some(1_700_000_150_000),
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn omitted_start_fields_stay_out_of_the_payload() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |method, payload| {
            assert_eq!(method, "start");
            assert_eq!(payload, r#"{"name":"Delivery","props":{"eta_minutes":15}}"#);
            Ok(json!({ "id": "activity-2" }))
        });
        let started = start("Delivery", &json!({ "eta_minutes": 15 }), None, None)
            .await
            .unwrap();
        assert_eq!(started.id, "activity-2");
    }

    #[tokio::test]
    async fn get_timeline_returns_entries() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |method, payload| {
            assert_eq!(method, "get_timeline");
            assert_eq!(payload, r#"{"name":"Weather"}"#);
            Ok(json!([{ "date": 10, "props": { "count": 2 } }]))
        });
        let entries = get_timeline("Weather").await.unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].date, 10);
        assert_eq!(entries[0].props["count"], 2);
    }

    #[tokio::test]
    async fn a_host_error_stays_a_plugin_error() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |method, _payload| {
            assert_eq!(method, "start");
            Err(("not_allowed".into(), "Live Activities are disabled".into()))
        });
        let error = start("Delivery", &json!({}), None, None).await.unwrap_err();
        assert_eq!(error.sdk, "widgets");
        assert_eq!(error.code, "not_allowed");
        assert_eq!(error.message, "Live Activities are disabled");
    }

    #[tokio::test]
    async fn reload_fails_when_no_host_is_installed() {
        let _guard = Guard::install();
        let error = reload("Weather").await.unwrap_err();
        assert_eq!(error.sdk, "widgets");
        assert_eq!(error.code, "not_installed");
    }

    #[tokio::test]
    async fn bad_json_is_an_invalid_response() {
        let _guard = Guard::install();
        install_mock_plugin("widgets", |_method, _payload| Ok(json!("nope")));
        let error = get_timeline("Weather").await.unwrap_err();
        assert_eq!(error.sdk, "widgets");
        assert_eq!(error.code, "invalid_response");
    }
}
