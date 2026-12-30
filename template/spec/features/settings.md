---
id: settings
title: Settings
status:
  ios: done
  android: done
  web: done
---

# Settings

## Summary

Lets the user choose the app's appearance, turn notifications on or off, and see which version they're running.

## Screens and states

**Settings**, opened from Home.

- Section `settings.appearance.title` with three choices: System, Light and Dark. The current choice is selected.
- Section `settings.notifications.title` with `settings.notifications.body` and a switch. The switch is off until the user turns it on.
- Section `settings.about.title` showing `settings.about.version` with the app version and build number.

## Behavior and rules

- The appearance applies to the whole app as soon as it's chosen. There's no save button.
- System follows the device's light or dark setting, including changes while the app is open.
- The choice is stored locally under the key `settings.appearance`, as `system`, `light` or `dark`. The key and values are the same on every platform.
- A missing or unknown stored value counts as `system`.
- The notifications switch writes `notifications.enabled` as `on` or `off` through `NotificationsRepository`. It applies immediately. There is no save button. Off is the default, including a missing stored value. The inbox itself is unchanged; off stops the in-app banner and OS delivery.
- The first launch asks for notification permission once, and only when the system has not been asked yet. Allow turns the switch on and registers the device. Deny leaves the switch off and is not asked again on later launches.
- Settings is where the choice changes after that. Turning the switch on asks only when the system can still show the prompt. If permission was already denied, iOS and Android open the system notification settings. On web the prompt cannot be shown again, so the switch stays off.
- That default, the selected choice, and the id written back are decided by `settings_load` and `settings_reduce` in `core/crates/modules/settings`. Each app stores the raw string under `settings.appearance` and performs the effect. The view models do not parse the stored value. Copy and the version line stay in the apps.
## Acceptance criteria

- AC-settings-1: Appearance defaults to System.
- AC-settings-2: Choosing an appearance applies it to the whole app immediately.
- AC-settings-3: The chosen appearance is still applied after the app restarts.
- AC-settings-4: Settings shows the app version and build number.
- AC-settings-5: Notifications default to off.
- AC-settings-6: Turning notifications on is still on after the app restarts.

## Platform notes

- iOS: a `Form`, with the appearance as an inline `Picker` (checkmarks).
- Android: radio buttons in a selectable group; the top app bar has a back button, labeled `common.back`. That string is Android-only: iOS (navigation bar) and web (site header) get back from the system and the page chrome.
- Web: a radio group in a card. The stored appearance is applied before the first paint, so there's no flash of the wrong theme. That script runs before the Rust module loads. It matches `appearance_is_dark`: `dark` is dark, `light` is light, and anything else follows the system. After hydration, the page uses `appearance_is_dark` itself. The settings screen renders `settings_load` with no stored input until hydration finishes, then the stored string.

## Test IDs

- `settings.appearance`: the appearance choices.
- `settings.notifications`: the notifications switch.
- `settings.version`: the version text.

## Assumptions

- No "reset to defaults" action yet.
