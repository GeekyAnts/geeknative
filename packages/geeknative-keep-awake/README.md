# geeknative-keep-awake

Keeps the screen awake for a geeknative app. App Rust calls `geeknative_keep_awake::activate` and `geeknative_keep_awake::deactivate`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package hold the screen awake and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-keep-awake
```

| Function | What it does |
|---|---|
| `is_available() -> Result<bool, PluginError>` | Whether this platform can keep the screen awake. A browser without the Wake Lock API is false. |
| `activate(tag) -> Result<(), PluginError>` | Holds the screen awake until `deactivate` is called with the same tag.  `tag` defaults to `DEFAULT_TAG`. The screen sleeps again only after every active tag is released. |
| `deactivate(tag) -> Result<(), PluginError>` | Releases one tag. Releasing a tag that is not active fails with `tag_not_active`. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:keep-awake`, then `@geeknative/keep-awake` on npm.
