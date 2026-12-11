# geeknative-screen-capture

Screen capture protection and screenshot detection for a geeknative app. App Rust calls `geeknative_screen_capture::prevent_screen_capture` and `geeknative_screen_capture::allow_screen_capture`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts in this package apply the platform block and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-screen-capture
```

From `logic/src/`:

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

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:screen-capture`, then `@geeknative/screen-capture` on npm.
