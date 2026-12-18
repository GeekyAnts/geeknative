# geeknative-clipboard

Reads and writes the clipboard for a geeknative app. App Rust calls `geeknative_clipboard::get_string`, `geeknative_clipboard::set_string`, and the other clipboard functions. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors `expo-clipboard`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-clipboard
```


| Function | What it does |
|---|---|
| `get_string(preferred_format) -> Result<String, PluginError>` | Reads clipboard text. `preferred_format` defaults to plain text. A denied iOS paste is empty. |
| `set_string(text, options) -> Result<bool, PluginError>` | Writes `text`. `options` defaults to plain text. iOS and Android resolve `true`. |
| `has_string() -> Result<bool, PluginError>` | True when the clipboard holds plain text or HTML. |
| `get_image(format, jpeg_quality) -> Result<Option<ClipboardImage>, PluginError>` | Reads a clipboard image as a data URL, or `None` when there is no image. |
| `set_image(base64, is_sensitive) -> Result<(), PluginError>` | Writes a base64 image with no data-URL prefix. `is_sensitive` marks it on Android. |
| `has_image() -> Result<bool, PluginError>` | True when the clipboard holds an image. |
| `get_url() -> Result<Option<String>, PluginError>` | Reads a clipboard URL. Android and web return `unavailable`. A denied iOS paste is `None`. |
| `set_url(url) -> Result<(), PluginError>` | Writes a URL on iOS. Android and web return `unavailable`. |
| `has_url() -> Result<bool, PluginError>` | True when the clipboard holds a URL. Android and web return `unavailable`. |
| `take_clipboard_events() -> Result<Vec<ClipboardEvent>, PluginError>` | Returns clipboard changes since the last call, then clears them. Web returns `unavailable`. |
