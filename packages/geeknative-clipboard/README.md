# geeknative-clipboard

Reads and writes the clipboard for a geeknative app. App Rust calls `geeknative_clipboard::get_string`, `geeknative_clipboard::set_string`, and the other clipboard functions. The iOS, Android, and web hosts return a JSON envelope through `geeknative-sdk-core`. This mirrors `expo-clipboard`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-clipboard
```
