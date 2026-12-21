# geeknative-hinge

Foldable hinge angle and status for a geeknative app. App Rust calls `geeknative_hinge::get_hinge`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the hinge and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-hinge
```

From a feature crate:

```rust
geeknative_hinge::get_hinge().await?;
```

| Function | What it does |
|---|---|
| `is_available() -> Result<bool, PluginError>` | Whether this build and OS can report a hinge. This is not "this device has a hinge".  True on Android 11 and later, and on iOS 27.1 when the app was built with that SDK. False on web. |
| `get_hinge() -> Result<Option<Hinge>, PluginError>` | The current hinge, or `None` when the API is unavailable, the device has no hinge, or the window is not receiving hinge updates. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:hinge`, then `@geeknative/hinge` on npm.
