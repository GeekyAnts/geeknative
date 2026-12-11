# geeknative-file-system

App-private files for a geeknative app. App Rust calls `geeknative_file_system::file_write` and `geeknative_file_system::file_read_text`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read and write `document` and `cache` from `get_paths` and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-file-system
```

`document` and `cache` stay inside the app sandbox. `bundle` is the read-only app bundle on iOS and null on Android and web. No storage permission is required.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:file-system`, then `@geeknative/file-system` on npm.
