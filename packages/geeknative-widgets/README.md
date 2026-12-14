# geeknative-widgets

Home screen widgets, iOS Live Activities, and Android custom notifications for a geeknative app. This mirrors expo-widgets. App Rust calls `geeknative_widgets::update_snapshot`, `geeknative_widgets::update_timeline`, `geeknative_widgets::start`, and `geeknative_widgets::post`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-widgets
```

From `logic/src/`:

```rust
geeknative_widgets::create_widget("Counter", Some(&serde_json::json!({ "count": 0 }))).await?;
geeknative_widgets::update_snapshot("Counter", &serde_json::json!({ "count": 5 })).await?;
```

`date`, `stale_date`, `content_date`, and `after` are unix milliseconds. `update_timeline` entries are `{ date, props }`. Android posts custom notifications and returns `permission_denied` without `POST_NOTIFICATIONS`. A browser returns `unavailable`.
