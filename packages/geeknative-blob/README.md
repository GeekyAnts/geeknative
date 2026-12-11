# geeknative-blob

In-memory blobs for a geeknative app. App Rust calls `geeknative_blob::create`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package keep the bytes and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-blob
```

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:blob`, then `@geeknative/blob` on npm.
