---
title: Capability packages
description: How a geeknative package is installed, how Rust calls it, and how the four registries link.
---

A capability package is a device API the three apps share. Location, camera, image picker, image manipulator, haptic, battery, blob, brightness, device, file system, hinge, keep awake, screen capture, screen orientation, SQLite, secure store, maps, speech, SMS, video, widgets, and calendar ship in this repo. App code calls a Rust function. Cargo links that function into `liblogic`. Xcode, Gradle, and npm link the device code.

```sh
npx geeknative add-package geeknative-location
npx geeknative add-package geeknative-haptic
```

Haptic calls `geeknative_haptic::impact`, `geeknative_haptic::notification`, and `geeknative_haptic::selection`. The rest of this page uses location as the example. Camera, the image picker, and the image manipulator are described below. Each package installs the same way.

The project must use `"logic": "shared"`. The command reads `geeknative.module.json` and writes the coordinates. A package found on disk is linked by path: a Cargo path for the crate and `geeknative-sdk-core`, a Swift package path, a Gradle project, and an npm `file:` link. A published package keeps the registry coordinates below.

| Registry | What it installs | What links it |
|---|---|---|
| crates.io | `geeknative-location` and `geeknative-sdk-core` | Cargo, into `liblogic` |
| npm | `@geeknative/location` | the web app |
| Swift Package Manager | `GeeknativeLocation` | Xcode, through `apps/ios/GeeknativePackages` |
| Maven | `dev.geeknative:location` | Gradle, through `geeknative.packages.gradle.kts` |

`make gen` registers `LocationPlugin` in `AppSdks`. It does not copy the Swift, Kotlin, or TypeScript into the app.

From `logic/src/`:

```rust
let fix = geeknative_location::get_current_location(
    &geeknative_location::LocationOptions::high(),
).await?;
```

`geeknative_location::get_current_location` calls `geeknative_sdk_core::invoke`. The app installs one plugin host into that crate at launch. The package looks the host up in the same crate, so both sides must depend on the same `geeknative-sdk-core` version. `add-package` refuses a mismatch.

The host returns the same JSON envelope as `geeknative native-module`: `{"ok":true,"data":...}` or `{"ok":false,"code","message"}`.

Location still needs a usage string and Android permissions. `add-package` prints them. Set `INFOPLIST_KEY_NSLocationWhenInUseUsageDescription` in `apps/ios/Config/App.xcconfig`. Add `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION` to `AndroidManifest.xml` until the published Android archive merges them.

Camera is the same shape. Install it with `npx geeknative add-package geeknative-camera`, then call `geeknative_camera::capture_photo` with `CameraOptions::back()` or `CameraOptions::front()`. That opens the device camera. The person takes the photo, and the host returns that camera's JPEG at full quality as `{ mime_type, width, height, base64 }`. On Android, `CameraOptions::front()` asks the camera app for the front camera. A desktop browser takes a still from the webcam at the largest size the camera offers. Set `INFOPLIST_KEY_NSCameraUsageDescription` and add `CAMERA` on Android.

The image picker is the same shape, and it is a different job from the camera. Install it with `npx geeknative add-package geeknative-image-picker`, then call `geeknative_image_picker::launch_library` or `geeknative_image_picker::launch_camera` with `PickOptions::library()` or `PickOptions::camera()`. The host opens the system picker: `PHPickerViewController` on iOS, the system photo picker on Android, and the browser file dialog on web. A dismiss comes back as `canceled: true` with an empty `assets` list. Each asset has a `uri` the screen draws with SwiftUI `Image`, Compose `Image`, or `<img>`. Set `INFOPLIST_KEY_NSCameraUsageDescription` and `INFOPLIST_KEY_NSPhotoLibraryUsageDescription`. Android needs `CAMERA` for the camera method. The photo picker itself does not need a storage permission.

The image manipulator is the same shape. Install it with `npx geeknative add-package geeknative-image-manipulator`, then call `geeknative_image_manipulator::manipulate` with a `file` or `data:image` URI, a list of `Action` values (`Resize`, `Rotate`, `Flip`, `Crop`), and `SaveOptions::jpeg`, `SaveOptions::png`, or `SaveOptions::webp`. iOS draws with `UIGraphicsImageRenderer`. Android draws with `Bitmap`. Web draws with canvas. The host writes the result in the app cache and returns `{ uri, width, height, mime_type, base64 }`. The screen draws that `uri` with the platform image view.

Battery is the same shape. Install it with `npx geeknative add-package geeknative-battery`, then call `geeknative_battery::get_power_state`. It needs no permission.

Brightness is the same shape. Install it with `npx geeknative add-package geeknative-brightness`, then call `geeknative_brightness::get_brightness` and `geeknative_brightness::set_brightness`. System brightness on Android needs `WRITE_SETTINGS`.

Screen orientation is the same shape. Install it with `npx geeknative add-package geeknative-screen-orientation`, then call `geeknative_screen_orientation::lock` and `geeknative_screen_orientation::get_orientation`. `unlock` restores the default policy. It needs no permission. A browser without the Screen Orientation API cannot lock, and a lock outside a user gesture fails with `not_allowed`.

Keep awake is the same shape. Install it with `npx geeknative add-package geeknative-keep-awake`, then call `geeknative_keep_awake::activate` and `geeknative_keep_awake::deactivate`. Pass `None` for the default tag, or a tag per screen. The screen sleeps again only after every tag is released. Releasing a tag that is not active fails with `tag_not_active`. It needs no permission. Web uses the Wake Lock API and fails with `not_allowed` outside a user gesture.

Hinge is the same shape. Install it with `npx geeknative add-package geeknative-hinge`, then call `geeknative_hinge::get_hinge`. The reading is `{ angle, status }` or `None`. `angle` is degrees, `0` closed and `180` flat. `status` is `closed`, `partially_open`, `fully_open`, or `unknown`. `is_available` means the OS can report a hinge, not that this device has one. Android 11 and later reads the hinge angle sensor and a `FoldingFeature`. Android never reports `closed`. iOS needs 27.1 and a build made with that SDK, through `UIHingeInteraction`. Web is always unavailable and returns `None`. It needs no permission.

Device is the same shape. Install it with `npx geeknative add-package geeknative-device`, then call `geeknative_device::get_info`. Sideloading checks on Android need `REQUEST_INSTALL_PACKAGES`.

File system is the same shape. Install it with `npx geeknative add-package geeknative-file-system`, then call `geeknative_file_system::file_write` and `geeknative_file_system::file_read_text`. Paths come from `geeknative_file_system::get_paths`: `document` and `cache` are app-private, and `bundle` is null on Android and web. It needs no permission.

Blob is the same shape. Install it with `npx geeknative add-package geeknative-blob`, then call `geeknative_blob::create`. Parts are text, bytes, or another blob. `slice`, `text`, and `bytes` read it. `native` line endings become LF. It needs no permission.

Screen capture is the same shape. Install it with `npx geeknative add-package geeknative-screen-capture`, then call `geeknative_screen_capture::prevent_screen_capture` and `geeknative_screen_capture::allow_screen_capture`. Pass `None` for the `"default"` key, or a key per screen so one screen can allow capture while another stays blocked. Android sets `FLAG_SECURE`, which blocks screenshots, recording, and `android.media.projection` even when the app is backgrounded. iOS hides the window from capture. `enable_screenshot_detection` counts screenshots taken while the app is in front, and `take_screenshot_events` returns that count and clears it. Android 14 and later needs `DETECT_SCREEN_CAPTURE`, which the package manifest merges. Android 13 and earlier can see a screenshot only when the app already holds `READ_MEDIA_IMAGES` or `READ_EXTERNAL_STORAGE`. Web cannot block capture: `is_available` is false there.

Secure store is the same shape. Install it with `npx geeknative add-package geeknative-secure-store`, then call `geeknative_secure_store::set_item`, `geeknative_secure_store::get_item`, and `geeknative_secure_store::delete_item`. A key contains only letters, digits, `.`, `-`, and `_`. A value is at most 2048 bytes. iOS stores it in the keychain. `require_authentication` asks for biometrics there and needs `NSFaceIDUsageDescription`. Android stores it in encrypted preferences and returns `authentication_unavailable` for that option. Add `USE_BIOMETRIC` on Android. Web stores it in `localStorage`, which is not hardware-backed, and ignores the keychain service.

SQLite is the same shape. Install it with `npx geeknative add-package geeknative-sqlite`, then call `geeknative_sqlite::open` and `geeknative_sqlite::run`. The database name is the handle. One connection stays open until `close`. `exec` runs raw SQL and does not bind parameters. `run`, `get_first`, and `get_all` bind a JSON array for `?` or an object for `$name`, `:name`, and `@name`. `prepare`, `execute`, and `finalize` keep a statement on the host. `begin`, `commit`, and `rollback` are the transaction calls. `begin` takes the same lock as `BEGIN IMMEDIATE`. iOS stores the file in Application Support. Android stores it in the app databases directory. Web keeps the bytes in memory and writes them to IndexedDB. It needs no permission.

Maps is the same shape. Install it with `npx geeknative add-package geeknative-maps`, then call `geeknative_maps::set_camera`, `geeknative_maps::set_markers`, and `geeknative_maps::take_events` from `logic/src/`. `make gen` registers `MapsPlugin` in `AppSdks`. The screen places `MapView` from that package (SwiftUI MapKit on iOS, Google Maps Compose on Android, OpenStreetMap tiles on web). The view draws the camera and markers the plugin stores. Pan, zoom, and taps are not callbacks on the view. `take_events` returns them. `kind` is `map_click`, `marker_click`, or `camera_move`. A marker tap is only `marker_click`. `zoom` is a Web Mercator level from 1 to 18.

Speech is the same shape. Install it with `npx geeknative add-package geeknative-speech`, then call `geeknative_speech::speak`, `geeknative_speech::stop`, and `geeknative_speech::is_speaking`. Pitch `1` and rate `1` are the normal voice. `pause` and `resume` work on iOS and web. Android returns `unavailable` for those two. Android rejects text longer than 4000 characters. Web rejects text longer than 32767 characters. There are no speaking callbacks. `is_speaking` stays true while speech is paused. It needs no permission.

SMS is the same shape. Install it with `npx geeknative add-package geeknative-sms`, then call `geeknative_sms::is_available` and `geeknative_sms::send_sms`. The host opens the system composer and does not send the message itself. The result is `sent`, `cancelled`, or `unknown`. Android always returns `unknown` after the composer opens. iOS returns `sent` or `cancelled`, and `failed` is an error. The iOS simulator cannot send, so `is_available` is false there. Web has no composer: `is_available` is false, and `send_sms` returns `unavailable`. Android keeps the first attachment. iOS attaches every file. An attachment needs a `uri`, `mime_type`, and `filename`. It does not need `SEND_SMS`.

Video is the same shape. Install it with `npx geeknative add-package geeknative-video`, then call `geeknative_video::replace`, `geeknative_video::play`, `geeknative_video::pause`, and `geeknative_video::get_status` from `logic/src/`. `make gen` registers `VideoPlugin` in `AppSdks`. The screen places `VideoView` from that package (AVPlayer on iOS, `VideoView` on Android, an HTML video element on web). `replace` takes an `http`, `https`, or `file` URI, and web also accepts a page-relative path or a `blob:` URL. Pass no URI to unload. `status` is `idle`, `loading`, `readyToPlay`, or `error`. Volume is `0.0` to `1.0`. Playback rate is `0.0` to `16.0`. Android streaming needs `INTERNET`, which the package manifest merges.

Widgets is the same shape. Install it with `npx geeknative add-package geeknative-widgets`, then call `geeknative_widgets::update_snapshot`, `geeknative_widgets::update_timeline`, and `geeknative_widgets::start`. This mirrors expo-widgets. `make gen` registers `WidgetsPlugin` in `AppSdks`. `create_widget` registers a home screen widget by name. `update_snapshot` shows `props` immediately. `update_timeline` and `get_timeline` use entries of `{ date, props }`, and `date` is unix milliseconds. Timelines and `set_configuration_parameter_enum` run on iOS. Android and web return `unavailable`. Calling `update_timeline` before `create_widget` returns `missing_layout`. Live Activities are iOS only. `start` returns `{ id }`. `end` takes `dismissal_policy` of `default`, `immediate`, or `{ after }` with `after` inside the next four hours. When Live Activities are turned off, `start` returns `not_allowed`. `are_activities_enabled` reads that switch. `get_push_token` is a hex string or null. Android custom notifications use `create_custom_notification`, `post`, `get`, `get_active`, `get_props`, `update_notification`, `cancel`, and `cancel_all`. `post` needs `POST_NOTIFICATIONS` and returns `permission_denied` without it. A disabled notification setting returns `not_allowed`. `color` is `#RRGGBB` or `#AARRGGBB`. An unknown `channel_id` or `small_icon` returns `invalid_payload`. `get_props` and `update_notification` return `not_found` after the notification is gone. iOS and web return `unavailable` for custom notifications. `widgets_directory` is a `file://` directory on Android and null on iOS when no app group is configured. Web returns `unavailable` for every call. The widget reads `widget.<name>.snapshot` and `widget.<name>.timeline` from SharedPreferences `dev.geeknative.widgets` on Android and the UserDefaults suite of the same name on iOS.

Calendar is the same shape. Install it with `npx geeknative add-package geeknative-calendar`, then call `geeknative_calendar::get_calendars`, `geeknative_calendar::create_event`, and `geeknative_calendar::list_events`. This mirrors expo-calendar. `make gen` registers `CalendarPlugin` in `AppSdks`. Dates are ISO 8601 strings. `get_calendar_permissions` and `request_calendar_permissions` take `write_only`. Write-only access can create events. It cannot read calendars, except `get_calendars` with `entity_type` `event`, which returns the virtual calendar. Creating, updating, or deleting a calendar needs full access. `get_default_calendar_sync`, `get_sources_sync`, `present_picker`, and every reminder call run on iOS. Android returns `unavailable` for those. Attendee changes and extended properties run on Android. iOS returns `unavailable` for those. `delete_extended_property` returns false when the name was not stored. On a Google account the property name starts with `private:` or `shared:`. `add_event_with_form`, `edit_event_in_calendar`, and `open_event_in_calendar` open the system dialog. Android dialog results use `done`, and the id is null. iOS uses `saved`, `canceled`, `deleted`, `done`, or `responded`. A second dialog returns `not_allowed`. A missing id returns `not_found`. Web returns `unavailable`. Android needs `READ_CALENDAR` and `WRITE_CALENDAR`. iOS needs the calendar and reminders usage strings, including the iOS 17 full-access and write-only keys.

Android reads the Google Maps key from the app manifest. Add `<meta-data android:name="com.google.android.geo.API_KEY" android:value="your-key" />` to `AndroidManifest.xml`. The value belongs in `.env` as `MAPS_API_KEY` (the `mapsApiKey` secret). iOS uses Apple Maps and needs no key. The web view needs no key. `add-package` does not write the manifest.

`geeknative native-module` remains the tool for a function that belongs to one app. Those files are written once and are not updated when the framework is. A package is updated by publishing a new version and running `add-package` again.
