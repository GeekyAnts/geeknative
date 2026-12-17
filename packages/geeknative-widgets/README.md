# geeknative-widgets

Home screen widgets, iOS Live Activities, and Android custom notifications for a geeknative app. Shared widget contracts and business logic stay in Rust, while platform widget UI renders natively with SwiftUI and WidgetKit on iOS and Jetpack Glance Compose App Widgets on Android.

## Install

Install from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-widgets
```

## Declare widgets (`contracts/widgets.json`)

Add `contracts/widgets.json` and run `make gen`:

```json
{
  "enableLiveActivities": true,
  "widgets": [
    {
      "name": "lab",
      "displayName": "Package Lab",
      "description": "Live snapshot, scheduled timeline, and interactive counter.",
      "ios": {
        "supportedFamilies": ["systemSmall", "systemMedium"]
      },
      "android": {
        "minWidth": 180,
        "minHeight": 110,
        "targetCellWidth": 3,
        "targetCellHeight": 2,
        "resizeMode": "horizontal|vertical"
      }
    }
  ]
}
```

`make gen` generates App Group entitlements (`group.<app.id>`), wires the `AppWidgets` WidgetKit extension target on iOS, generates `@xml/generated_widget_<name>` provider metadata and `<receiver>` entries in `AndroidManifest.xml` on Android, and seeds starter native widget UI files (`apps/ios/AppWidgets/` and `apps/android/app/src/main/kotlin/app/widgets/`) when missing.

## Shared Rust API (`core/crates/app`)

```rust
use geeknative_widgets::{
    create_widget, get_placed_widgets, get_snapshot, get_timeline, is_pin_widget_supported,
    reload, reload_all, request_pin_widget, take_user_interactions, update_snapshot,
    update_timeline, TimelineEntry,
};

let initial = serde_json::json!({ "title": "Package Lab", "body": "Ready", "count": 0 });
create_widget("lab", Some(&initial)).await?;

// Immediate snapshot update
update_snapshot("lab", &serde_json::json!({ "title": "Package Lab", "body": "Updated", "count": 5 })).await?;

// Scheduled timeline entries (unix milliseconds)
update_timeline("lab", &[
    TimelineEntry::new(now_ms, serde_json::json!({ "title": "Now", "body": "Active", "count": 5 })),
    TimelineEntry::new(now_ms + 60_000, serde_json::json!({ "title": "Next", "body": "Scheduled", "count": 6 })),
]).await?;

let active = get_snapshot("lab").await?;
let entries = get_timeline("lab").await?;
let placed = get_placed_widgets(Some("lab")).await?;
let interactions = take_user_interactions().await?;
if is_pin_widget_supported().await? {
    let _ = request_pin_widget("lab").await?;
}
reload("lab").await?;
reload_all().await?;
```

## Native Widget UI & Interactions

- **iOS (`GeeknativeWidgetsKit`)**: Conform a struct in `apps/ios/AppWidgets/` to `GeeknativeHomeWidget` and render SwiftUI in `render(props:environment:)`. Use `GeeknativeWidgetButton` or `GeeknativeWidgetToggle` for iOS 17+ interactive `AppIntent` controls that mutate props in the shared App Group container without waking the main app.
- **Android (`dev.geeknative.widgets`)**: Subclass `GeeknativeGlanceWidget<Props>` and `GeeknativeWidgetReceiver` in `apps/android/app/src/main/kotlin/app/widgets/`. Use `geeknativeWidgetAction`, `geeknativeWidgetIncrementAction`, or `geeknativeWidgetToggleAction` on Glance buttons to run `GeeknativeWidgetActionCallback` on the Home Screen and queue `UserInteractionEvent`s for `take_user_interactions`.
- **Live Activities & Custom Notifications**: `create_live_activity`, `start`, `update`, `end`, `get_instances`, and `get_push_token` drive ActivityKit on iOS (`GeeknativeLiveActivityAttributes`). `create_custom_notification`, `post`, `update_notification`, `get`, `get_active`, `get_props`, `cancel`, and `cancel_all` drive Android notifications (`GeeknativeCustomNotifications`). Web returns `unavailable`.


| Function | What it does |
|---|---|
| `create_widget(name, initial_props) -> Result<(), PluginError>` | Registers widget `name` and optional `initial_props` in the shared widget store. |
| `reload(name) -> Result<(), PluginError>` | Reloads widget `name` so the system redraws it immediately. |
| `reload_all() -> Result<(), PluginError>` | Reloads every widget owned by this application. |
| `update_snapshot(name, props) -> Result<(), PluginError>` | Shows `props` immediately and reloads the widget. Needs `create_widget` first. |
| `get_snapshot(name) -> Result<Option<Value>, PluginError>` | Reads the currently active props for widget `name` (active timeline entry, snapshot, or `initial_props`), including updates made directly by interactive buttons/toggles on the Home Screen widget. |
| `update_timeline(name, entries) -> Result<(), PluginError>` | Schedules `entries` and reloads the widget on iOS (WidgetKit timeline) and Android (scheduled AppWidget timeline). Web returns `unavailable`. |
| `get_timeline(name) -> Result<Vec<TimelineEntry>, PluginError>` | Timeline entries scheduled for `name`, including past and future ones. Web returns `unavailable`. |
| `get_placed_widgets(name) -> Result<Vec<PlacedWidget>, PluginError>` | Widgets currently placed on the user's Home Screen or Lock Screen. Pass `Some(name)` to filter to one kind. |
| `is_pin_widget_supported() -> Result<bool, PluginError>` | Whether the current launcher supports requesting to pin a widget from inside the app (Android 8.0+). Returns `false` on iOS (where widgets are added from the native Home Screen picker). |
| `request_pin_widget(name) -> Result<bool, PluginError>` | Asks the system launcher to present its "Add to Home Screen" pin sheet for widget `name` on Android. Returns `unavailable` on iOS and web. |
| `take_user_interactions() -> Result<Vec<UserInteractionEvent>, PluginError>` | Drains and returns user interactions triggered by interactive controls on widgets or custom notifications. |
| `set_configuration_parameter_enum(name, parameter_name, options) -> Result<(), PluginError>` | Replaces runtime enum options for `parameter_name`. Omit `options` to clear them. |
| `widgets_directory() -> Result<Option<String>, PluginError>` | Shared `file://` directory for widget images, or null when no app group is configured on iOS. |
| `create_live_activity(name) -> Result<(), PluginError>` | Registers a Live Activity factory named `name`. Android and web return `unavailable`. |
| `are_activities_enabled() -> Result<bool, PluginError>` | Whether the user allows this app to start Live Activities. |
| `start(name, props, url, stale_date) -> Result<LiveActivity, PluginError>` | Starts a Live Activity and returns its id. Disabled activities return `not_allowed`. |
| `get_instances(name) -> Result<Vec<LiveActivity>, PluginError>` | Active Live Activities for `name`. |
| `update(id, props, stale_date) -> Result<(), PluginError>` | Updates Live Activity `id`. `stale_date` is when the system may mark it stale. |
| `end(id, dismissal_policy, props, content_date) -> Result<(), PluginError>` | Ends Live Activity `id`. An older `content_date` is ignored. A missing id returns `not_found`. |
| `get_id(id) -> Result<String, PluginError>` | ActivityKit identifier for Live Activity `id`. |
| `get_push_token(id) -> Result<Option<String>, PluginError>` | Push token for Live Activity `id`, or null when push is off or the token is not ready. |
| `create_custom_notification(name) -> Result<(), PluginError>` | Registers a custom notification layout named `name`. iOS and web return `unavailable`. |
| `post(name, props, options) -> Result<CustomNotification, PluginError>` | Posts a custom notification. Missing `POST_NOTIFICATIONS` returns `permission_denied`. |
| `get(name, id) -> Result<Option<CustomNotification>, PluginError>` | Active notification `id` for layout `name`, or null when it is gone. |
| `get_active(name) -> Result<Vec<CustomNotification>, PluginError>` | Active notifications posted with layout `name`. |
| `get_props(id) -> Result<Value, PluginError>` | Props currently shown by notification `id`. A dismissed notification returns `not_found`. |
| `update_notification(id, props, options) -> Result<(), PluginError>` | Replaces the props of notification `id`. Omitted options keep their previous values. |
| `cancel(id) -> Result<(), PluginError>` | Removes notification `id` from the shade. |
| `cancel_all(name) -> Result<(), PluginError>` | Removes every active notification posted with layout `name`. |
