# geeknative-document-picker

The system document picker for a geeknative app. App Rust calls `geeknative_document_picker::pick`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts open the platform picker and return a JSON envelope through `geeknative-sdk-core`.

iOS uses `UIDocumentPickerViewController`. Android uses `ACTION_OPEN_DOCUMENT`. Web uses the browser file dialog. `PickOptions::any()` copies one file of any type into the app cache. `copy_to_cache` is a no-op on web, where the URI is a `blob:` URL.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-document-picker
```

It needs no permission.

| Function | What it does |
|---|---|
| `pick(options) -> Result<PickResult, PluginError>` | Opens the system document picker. A dismiss is `canceled: true` and an empty `assets` list. |

`PickOptions::any()` asks for one file of any type and copies it into the app cache. `PickOptions::of(types)` limits that file to `types`. A type is a MIME type (`application/pdf`) or an extension (`.pdf`).

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:document-picker`, then `@geeknative/document-picker` on npm.
