# geeknative-secure-store

Encrypted key-value storage for a geeknative app. App Rust calls `geeknative_secure_store::set_item`, `geeknative_secure_store::get_item`, and `geeknative_secure_store::delete_item`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package store the value and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-secure-store
```

iOS stores the value in the keychain. The default service is `app`. `require_authentication` protects the item with biometrics and needs `NSFaceIDUsageDescription`. Android stores the value in encrypted shared preferences. The default preferences name is `SecureStore`. `require_authentication` returns `authentication_unavailable` there, because the plugin host has no activity to show a biometric prompt. Web stores the value in `localStorage` under the item key. That storage is not hardware-backed, the keychain service is ignored, and `can_use_biometric_authentication` is false.

A key contains only letters, digits, `.`, `-`, and `_`. A value is at most 2048 bytes. A missing key is `None`, not an error.

| Function | What it does |
|---|---|
| `set_item(key, value, options) -> Result<(), PluginError>` | Stores `value` under `key`. Replaces a value already stored for the same key and options. |
| `get_item(key, options) -> Result<Option<String>, PluginError>` | Reads the value stored under `key`. `Ok(None)` means the key is absent. |
| `delete_item(key, options) -> Result<(), PluginError>` | Removes the value stored under `key`. Missing keys succeed. |
| `is_available() -> Result<bool, PluginError>` | Whether this host can store a value. |
| `can_use_biometric_authentication() -> Result<bool, PluginError>` | Whether the device can ask for a biometric before reading a value. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:secure-store`, then `@geeknative/secure-store` on npm.
