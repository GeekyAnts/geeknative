# geeknative-keep-awake

Keeps the screen awake for a geeknative app. App Rust calls `geeknative_keep_awake::activate` and `geeknative_keep_awake::deactivate`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package hold the screen awake and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-keep-awake
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:keep-awake`, then `@geeknative/keep-awake` on npm.
