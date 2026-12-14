# geeknative-localization

Locale and calendar settings for a geeknative app, mirroring expo-localization. App Rust calls `geeknative_localization::get_locales` and `geeknative_localization::get_calendars`. The iOS, Android, and web hosts read the system locale and return a JSON envelope through `geeknative-sdk-core`. `get_locales` returns at least one locale in the user's order. Web leaves currency and measurement null. `get_calendars` returns one calendar. It needs no permission.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-localization
```

From `logic/src/`:

```rust
let locales = geeknative_localization::get_locales().await?;
let calendars = geeknative_localization::get_calendars().await?;
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:localization`, then `@geeknative/localization` on npm.
