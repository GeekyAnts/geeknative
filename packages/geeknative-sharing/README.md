# geeknative-sharing

Opens the system share sheet for a local file, mirroring expo-sharing. App Rust calls `geeknative_sharing::is_available` and `geeknative_sharing::share`. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-sharing
```
