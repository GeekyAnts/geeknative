# geeknative-blob

In-memory blobs for a geeknative app. App Rust calls `geeknative_blob::create`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package keep the bytes and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-blob
```

| Function | What it does |
|---|---|
| `create(parts, options) -> Result<Blob, PluginError>` | Builds a blob from text, bytes, and blobs the host already has. |
| `Blob::slice(start, end, content_type) -> Result<Blob, PluginError>` | A new blob holding `start..end`. Indexes follow the File API: negatives count from the end. |
| `Blob::text() -> Result<String, PluginError>` | UTF-8 text. Invalid sequences become U+FFFD. |
| `Blob::bytes() -> Result<Vec<u8>, PluginError>` | A copy of the bytes. |
| `Blob::release() -> Result<(), PluginError>` | Drops the host entry. A later read is `not_found`. |
| `Blob::chunks() -> Result<Vec<Vec<u8>>, PluginError>` | The bytes split into `CHUNK_SIZE` pieces, matching a blob `stream()` read. |

`BlobOptions::transparent()` keeps CR and LF as written. `BlobOptions::native()` turns CR, LF, and CRLF in string parts into LF. Both start with an empty MIME type.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:blob`, then `@geeknative/blob` on npm.
