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

## Shared Rust API (`logic/src/`)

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
