# geeknative-screen-capture

Screen capture protection and screenshot detection for a geeknative app. App Rust calls `geeknative_screen_capture::prevent_screen_capture` and `geeknative_screen_capture::allow_screen_capture`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package apply the platform block and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-screen-capture
```

From a feature crate:

```rust
geeknative_screen_capture::prevent_screen_capture(Some("checkout")).await?;
geeknative_screen_capture::allow_screen_capture(Some("checkout")).await?;
```

`None` uses the key `"default"`. Capture stays blocked until every key passed to `prevent_screen_capture` has been allowed. Use a key per screen so one screen can allow capture without uncovering another.

On Android the host sets `FLAG_SECURE`. That blocks screenshots, screen recording, and third-party capture through `android.media.projection`, including while the app is backgrounded. It also shows a blank tile in the recents list. On iOS the host hides the window from screenshots and recordings, and covers the window while a recording is in progress.

`enable_screenshot_detection` counts screenshots taken while the app is in front. `take_screenshot_events` returns that count and clears it. This package has no listeners. Call `take_screenshot_events` when the app needs the count.

Screenshot detection needs no prompt on iOS, or on Android 14 and later (`DETECT_SCREEN_CAPTURE` is merged from this package). On Android 13 and earlier the host can see a screenshot only when the app already holds `READ_MEDIA_IMAGES` (Android 13) or `READ_EXTERNAL_STORAGE` (Android 12 and earlier). `get_permission` reports that status. It does not show a dialog.

`enable_app_switcher_protection` covers the iOS app switcher. `blur_intensity` is from `0.0` to `1.0` and defaults to `0.5`. Android uses `FLAG_SECURE` for the same recents blanking.

`is_available` is false on web. Browsers cannot block a screenshot, so prevent, allow, detection, and switcher protection return `not_available` there.

| Function | What it does |
|---|---|
| `is_available() -> Result<bool, PluginError>` | True on iOS and Android. False on web, which cannot block a screenshot. |
| `prevent_screen_capture(key) -> Result<(), PluginError>` | Blocks screenshots and screen recording until every active key is allowed.  `key` defaults to `"default"`. A second key stays blocked after the first key is allowed. On Android this sets `FLAG_SECURE`, which also blocks `android.media.projection` and blanks the app in the recents list. On iOS the host hides the window from capture. |
| `allow_screen_capture(key) -> Result<(), PluginError>` | Drops one key. Capture stays blocked while any other key is still active.  Allowing a key that was never prevented does nothing. |
| `is_screen_capture_prevented() -> Result<bool, PluginError>` | Whether at least one key is still blocking capture. |
| `is_screen_captured() -> Result<bool, PluginError>` | Whether the screen is being recorded or mirrored. iOS reads the system capture flag. Android has no equivalent query, so the host returns false there. |
| `get_permission() -> Result<String, PluginError>` | Permission for screenshot detection: `granted` or `denied`.  iOS is always `granted`. Android 14 and later is `granted` when `DETECT_SCREEN_CAPTURE` is on the manifest. Older Android needs a photo permission the app already holds. |
| `request_permission() -> Result<String, PluginError>` | Same status as `get_permission`. The host does not present a permission dialog. |
| `enable_screenshot_detection() -> Result<(), PluginError>` | Starts counting screenshots taken while this app is in front. |
| `disable_screenshot_detection() -> Result<(), PluginError>` | Stops counting screenshots. Events already counted stay until `take_screenshot_events`. |
| `take_screenshot_events() -> Result<ScreenshotEvents, PluginError>` | Returns how many screenshots were counted since the last call, then clears that count.  This package has no listeners. Call this when the app needs the count. |
| `enable_app_switcher_protection(blur_intensity) -> Result<(), PluginError>` | Covers the app in the iOS app switcher. `blur_intensity` is from `0` to `1` and defaults to `0.5`.  Android already blanks the recents snapshot when capture is prevented. This call still marks switcher protection on, and it sets `FLAG_SECURE` even when no capture key is active. |
| `disable_app_switcher_protection() -> Result<(), PluginError>` | Removes the app-switcher cover. Capture keys are left as they are. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:screen-capture`, then `@geeknative/screen-capture` on npm.
