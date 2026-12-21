# geeknative-localization

Locale and calendar settings for a geeknative app, mirroring expo-localization. App Rust calls `geeknative_localization::get_locales` and `geeknative_localization::get_calendars`. The iOS, Android, and web hosts read the system locale and return a JSON envelope through `geeknative-sdk-core`. `get_locales` returns at least one locale in the user's order. Web leaves currency and measurement null. `get_calendars` returns one calendar. It needs no permission.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-localization
```

From a feature crate:

```rust
let locales = geeknative_localization::get_locales().await?;
let calendars = geeknative_localization::get_calendars().await?;
```

| Function | What it does |
|---|---|
| `get_locales() -> Result<Vec<Locale>, PluginError>` | User locales in preference order. At least one. Web currency and measurement fields are null. |
| `get_calendars() -> Result<Vec<Calendar>, PluginError>` | Preferred calendars. One entry: calendar id, time zone, 24-hour clock, and first weekday. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:localization`, then `@geeknative/localization` on npm.
