# geeknative-sqlite

SQLite for a geeknative app. App Rust calls `geeknative_sqlite::open` and `geeknative_sqlite::run`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package run the SQL and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-sqlite
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:sqlite`, then `@geeknative/sqlite` on npm.
