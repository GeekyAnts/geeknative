# geeknative-file-system

App-private files for a geeknative app. App Rust calls `geeknative_file_system::file_write` and `geeknative_file_system::file_read_text`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package read and write `document` and `cache` from `get_paths` and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-file-system
```

`document` and `cache` stay inside the app sandbox. `bundle` is the read-only app bundle on iOS and null on Android and web. No storage permission is required.

| Function | What it does |
|---|---|
| `get_paths() -> Result<StoragePaths, PluginError>` | Document, cache, and bundle directories. |
| `get_disk_space() -> Result<DiskSpace, PluginError>` | Free and total disk space, in bytes. |
| `file_create(uri, overwrite, intermediates) -> Result<(), PluginError>` | Creates an empty file. `intermediates` creates missing parents. `overwrite` replaces an existing file. |
| `file_write(uri, text, base64) -> Result<(), PluginError>` | Writes UTF-8 text or base64 bytes. Exactly one of `text` and `base64` must be set. |
| `file_read_text(uri) -> Result<String, PluginError>` | Reads a file as UTF-8 text. |
| `file_read_bytes(uri) -> Result<String, PluginError>` | Reads a file and returns standard base64. |
| `file_delete(uri) -> Result<(), PluginError>` | Deletes a file. |
| `file_info(uri, md5) -> Result<FileInfo, PluginError>` | File metadata. Set `md5` to include a hex digest. |
| `file_copy(from, to) -> Result<(), PluginError>` | Copies a file. Fails when the destination exists. |
| `file_move(from, to) -> Result<(), PluginError>` | Moves a file. Fails when the destination exists. |
| `file_rename(uri, name) -> Result<(), PluginError>` | Renames a file inside its parent directory. `name` is a single path segment. |
| `directory_create(uri, overwrite, intermediates) -> Result<(), PluginError>` | Creates a directory. `intermediates` creates missing parents. |
| `directory_delete(uri) -> Result<(), PluginError>` | Deletes a directory and everything inside it. |
| `directory_list(uri) -> Result<Vec<DirectoryEntry>, PluginError>` | Lists one level of children. |
| `directory_info(uri) -> Result<FileInfo, PluginError>` | Directory metadata. |
| `directory_copy(from, to) -> Result<(), PluginError>` | Copies a directory. Fails when the destination exists. |
| `directory_move(from, to) -> Result<(), PluginError>` | Moves a directory. Fails when the destination exists. |
| `directory_rename(uri, name) -> Result<(), PluginError>` | Renames a directory inside its parent. `name` is a single path segment. |
| `is_absolute(path) -> bool` | `true` when `path` is a `file://` URI or starts with `/`. |
| `normalize(path) -> String` | Collapses `.` and `..` in a file URI or a plain path. |
| `join(base, parts) -> String` | Joins `parts` onto `base`. An absolute part replaces the path so far. |
| `basename(path, ext) -> String` | The last path segment. When `ext` is set and the name ends with it, that suffix is removed. |
| `dirname(path) -> String` | The parent of `path`. |
| `extname(path) -> String` | The extension, including the dot. A leading dot does not count. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:file-system`, then `@geeknative/file-system` on npm.
