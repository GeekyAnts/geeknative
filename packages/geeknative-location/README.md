# geeknative-location

Foreground location for a geeknative app. App Rust calls `geeknative_location::get_current_location`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package perform the device call.

Install it from an app:

```sh
npx geeknative add-package geeknative-location
```

`geeknative.module.json` is the index. Publish crates.io, tag the Swift package, publish the Android AAR, then publish this npm package last.
