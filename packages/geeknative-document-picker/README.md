# geeknative-document-picker

The system document picker for a geeknative app. App Rust calls `geeknative_document_picker::pick`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts open the platform picker and return a JSON envelope through `geeknative-sdk-core`.

iOS uses `UIDocumentPickerViewController`. Android uses `ACTION_OPEN_DOCUMENT`. Web uses the browser file dialog. `PickOptions::any()` copies one file of any type into the app cache. `copy_to_cache` is a no-op on web, where the URI is a `blob:` URL.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-document-picker
```

It needs no permission. `geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:document-picker`, then `@geeknative/document-picker` on npm.
