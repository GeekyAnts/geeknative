# geeknative-location

Foreground location for a geeknative app. App Rust calls `geeknative_location::get_current_location`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read the device position and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-location
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:location`, then `@geeknative/location` on npm.
