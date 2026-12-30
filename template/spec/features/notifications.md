---
id: notifications
title: Notifications
status:
  ios: planned
  android: planned
  web: planned
---

# Notifications

## Summary

The starter keeps one inbox and presents a due row as an in-app banner while the app is on screen, or as an OS notification when it is not. Features write rows through `NotificationsRepository`. They do not talk to the notification center.

## User stories

- As a user, I want a message to appear as a banner while I am using the app, so that I notice it without leaving the screen.
- As a user, I want a notification on the device when the app is not on screen, so that I still see it.
- As a user, I want a tap to open the screen the row names, so that I land on the right place.

## Screens and states

There is no Notifications list screen. The in-app surface is a banner overlay on the root of each app.

**Banner**, shown when a due row is presented and the app is on screen.

- Title and body from the inbox row.
- A dismiss control labeled `notifications.bannerDismiss`.
- Auto-dismisses after a few seconds.
- A tap opens the row's `route` with `routeParams`.

## Behavior and rules

- Features `upsert` `NotificationsRepository`. Same `id` replaces the row.
- The inbox JSON, keys `notifications.inbox` and `notifications.enabled`, and the row fields stay as documented for the repository.
- `notifications.enabled` defaults to `off`. Off stores the row and presents nothing.
- `deliverAt: null` keeps the row in the inbox only. No banner and no OS notification.
- A `deliverAt` in the future is scheduled with the OS. When it becomes due, the presenter runs once and records `deliveredAt`.
- A due row with the app on screen shows the in-app banner and does not also raise an OS banner.
- A due row with the app off screen posts an OS notification, when permission and `notifications.enabled` allow it.
- The app may suppress both surfaces when the destination named by `route` and `routeParams` is already open. The default is not suppressed.
- A tap carries `route` and `routeParams`. The starter opens Settings for `settings`. `home` or an unknown route opens Home. A project adds its own routes to that map.
- After sign-in, the app may call `setUserId` so the install row's `userId` is that person. The default remains `""`.
- Push still upserts the same inbox row. A background FCM `notification` payload may be shown by the OS. A foreground push uses the in-app banner.

## Acceptance criteria

- AC-notifications-1: A row with `deliverAt: null` is stored and is not presented.
- AC-notifications-2: A due row with the app on screen shows the in-app banner and does not post an OS notification.
- AC-notifications-3: A due row with the app off screen posts an OS notification when delivery is on.
- AC-notifications-4: When `notifications.enabled` is off, a due row is stored and is not presented.
- AC-notifications-5: When the suppress hook says the destination is already open, neither surface is shown.
- AC-notifications-6: A tap payload includes `route` and `routeParams`.
- AC-notifications-7: `setUserId` is stored and written on the next install sync.
- AC-notifications-8 (ui): The banner shows the row title and body, and dismiss hides it.

## Copy

- `notifications.bannerDismiss`
- `notifications.bannerLabel`

## Platform notes

- iOS: the banner sits at the top of `RootView`. Foreground detection uses `UIApplication.shared.applicationState`.
- Android: the banner sits at the top of the activity content. Foreground detection uses `ProcessLifecycleOwner`.
- Web: the banner sits under the site header. Foreground detection uses `document.visibilityState`. The service worker handles a background notification click.

## Test IDs

- `notifications.banner`: the in-app banner.
- `notifications.bannerDismiss`: the banner dismiss control.

## Assumptions and open questions

- Assumption: the starter does not ship a Notifications list screen. A product adds its own inbox or chat list.
- Assumption: `deliverDue` runs on launch and when the app returns to the foreground.
