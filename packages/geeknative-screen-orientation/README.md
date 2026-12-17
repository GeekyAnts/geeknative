# geeknative-screen-orientation

Screen orientation for a geeknative app. App Rust calls `geeknative_screen_orientation::lock` and `geeknative_screen_orientation::get_orientation`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package apply the lock and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-screen-orientation
```

From a feature crate:

```rust
geeknative_screen_orientation::get_orientation().await?;
```

| Function | What it does |
|---|---|
| `get_orientation() -> Result<Orientation, PluginError>` | The orientation the screen is drawn in right now. |
| `get_orientation_lock() -> Result<OrientationLock, PluginError>` | The lock currently applied. `unknown` until a lock is set on web. |
| `lock(policy) -> Result<(), PluginError>` | Locks the interface to `policy`. `other` and `unknown` are rejected. |
| `unlock() -> Result<(), PluginError>` | Restores the default lock. On iOS that is every orientation except upside down. |
| `supports_orientation_lock(policy) -> Result<bool, PluginError>` | Whether this device can apply `policy`. `other` and `unknown` are false. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:screen-orientation`, then `@geeknative/screen-orientation` on npm.
