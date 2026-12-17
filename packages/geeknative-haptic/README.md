# geeknative-haptic

Haptic feedback for a geeknative app. App Rust calls `geeknative_haptic::impact`, `geeknative_haptic::notification`, and `geeknative_haptic::selection`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package play the pulse and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-haptic
```

From a feature crate:

```rust
geeknative_haptic::impact(geeknative_haptic::ImpactStyle::Medium).await?;
geeknative_haptic::notification(geeknative_haptic::NotificationKind::Success).await?;
geeknative_haptic::selection().await?;
```

| Function | What it does |
|---|---|
| `impact(style) -> Result<(), PluginError>` | Plays a short impact pulse. |
| `notification(kind) -> Result<(), PluginError>` | Plays a notification pulse. |
| `selection() -> Result<(), PluginError>` | Plays a selection pulse. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:haptic`, then `@geeknative/haptic` on npm.
