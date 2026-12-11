# geeknative-screen-orientation

Screen orientation for a geeknative app. App Rust calls `geeknative_screen_orientation::lock` and `geeknative_screen_orientation::get_orientation`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package apply the lock and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-screen-orientation
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:screen-orientation`, then `@geeknative/screen-orientation` on npm.
