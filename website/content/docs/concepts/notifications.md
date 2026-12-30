---
title: Notifications
description: One inbox for every geeknative app, plus Firebase push delivery and a local admin console.
---

Every generated app ships three pieces for notifications:

1. **The in-app inbox** (`NotificationsRepository`), stored on the device or behind a remote gateway.
2. **The presenter**, which shows a due row as an in-app banner while the app is on screen, or as an OS notification when it is not.
3. **Push delivery** through Firebase Cloud Messaging and Firestore, driven by `npm run admin` or `npm run notify`.

Features write inbox rows through `NotificationsRepository`. They never talk to the OS notification center or a push provider directly. The inbox and presenter work out of the box without Firebase: until a project is connected, the install registry skips registration and the local inbox continues to work.

## One record

iOS, Android and web store the same JSON array under `notifications.inbox`:

| Field | Meaning |
|---|---|
| `id` | Stable id. Saving the same id again replaces the row. |
| `kind` | Which feature produced it, such as `reservation.reminder`. |
| `title`, `body` | Copy already filled in from `contracts/strings`. |
| `createdAt` | When it was created, ISO-8601 UTC. |
| `readAt` | When it was read, or null. |
| `route`, `routeParams` | The screen a tap opens, and string parameters for that screen. |
| `deliverAt` | When the presenter may show it. Null keeps it in the inbox only. |
| `deliveredAt` | Set after the presenter has run, so the row is not shown again. |

`list` returns unread rows first, then the newest `createdAt`.

The device preference is separate: `notifications.enabled` is `on` or `off`, and it defaults to `off`. Settings shows it as a switch titled `settings.notifications.title`. Turning it off leaves the rows in place and stops the banner and OS delivery.

## Presenter

A feature `upsert`s one row. The starter decides the surface:

- `deliverAt: null`: inbox only.
- Due and the app is on screen: in-app banner (`notifications.banner`). Tap opens the row's `route` with `routeParams`. Dismiss hides it.
- Due and the app is off screen: OS notification, when permission and `notifications.enabled` allow it.
- The app may suppress both surfaces when the destination is already open.

The starter opens Settings for `settings`. `home` or an unknown route opens Home. A project adds its own routes to that map (`NotificationRoutes` on iOS and Android, `openNotificationRoute` on web). `deliverDue` runs on launch and when the app returns to the foreground.

There is no starter Notifications list screen.

## Local inbox

The live implementation writes that JSON on the device:

| Platform | Store |
|---|---|
| iOS | `UserDefaultsNotificationsRepository` |
| Android | `DataStoreNotificationsRepository` |
| Web | `LocalNotificationsRepository` (localStorage) |

`deliverDue(now)` finds rows whose `deliverAt` is due, sets `deliveredAt`, and hands each one to the starter presenter. That presenter talks to the in-app banner or the system notification center. Features do not.

## Remote inbox

`RemoteNotificationsRepository` takes a `NotificationGateway` (`list`, `save`, `remove`) and a local repository for the on/off preference. Permission stays on the device. The inbox moves to whatever the gateway calls, and the swap happens in `AppContainer` only.

When the server is imported with `geeknative import-api` and `apiBaseUrl` is set, the gateway is a thin wrapper around the exported function.

## Connecting Firebase

Each generated project includes `scripts/connect-firebase.mjs` and a local admin server (`admin/server.mjs`) that automate Firebase setup for the apps in `contracts/app.json` `platforms`.

1. Sign in to Google once on your machine:

```sh
npx firebase-tools login
```

2. Start the admin console and click **Connect Firebase**:

```sh
npm run admin
```

`connect-firebase.mjs` creates a Firebase project (saved in `.firebase/project.json`), enables Cloud Messaging and Firestore, registers a Firebase app for each platform in `contracts/app.json` using `id` and `name`, writes that platform's config file, provisions the default Firestore database, publishes `firestore.rules`, and generates `.firebase/service-account.json`. A project that keeps only Android and web does not register an iOS app or write `GoogleService-Info.plist`. After `geeknative add` brings in another platform, run Connect Firebase again so that app is registered. An existing project whose connect script still registers every platform picks up the current script with `make migrate`.

| Platform | Config file written |
|---|---|
| Android | `apps/android/app/google-services.json` |
| iOS | `apps/ios/App/GoogleService-Info.plist` |
| Web | `apps/web/.env.local` (includes `VITE_FIREBASE_VAPID_KEY`, falling back to Firebase's default web push key) |
| Server / CLI | `.firebase/service-account.json` (override with `GOOGLE_APPLICATION_CREDENTIALS`) |

Those credential files are git-ignored. `make doctor` checks whether Firebase is connected and warns (without failing the build) when the service account or a selected platform's config file is missing.

:::note
iOS push delivery also requires an APNs authentication key (`.p8`) from your Apple Developer account uploaded to Firebase Cloud Messaging settings, and running on a physical iPhone with Push Notifications enabled. Android and web push work immediately after connecting.
:::

## Device registration

`make gen` derives a Firestore collection name from `id` in `contracts/app.json` (`<slug>_data`, so `"com.example.bottle"` becomes `"com_example_bottle_data"`) and emits it on every platform:

- **iOS:** `AppIdentity.installsCollection` (`InstallRegistry.swift`)
- **Android:** `AppIdentity.INSTALLS_COLLECTION` (`InstallRegistry.kt`)
- **Web:** `AppIdentity.installsCollection` (`installs.ts` and `registerWebPush.ts`, backed by `public/firebase-messaging-sw.js`)

When a platform's Firebase config file is present, the first launch asks for notification permission once, if the system has not been asked yet. Allow turns `notifications.enabled` on and writes one document keyed by `token` into `<slug>_data`. Deny leaves the preference off and is not asked again. Settings changes it later. If permission was already denied, iOS and Android open the system notification settings; the web prompt cannot be shown again.

| Field | Value |
|---|---|
| `token` | The FCM registration token (also the Firestore document ID) |
| `platform` | `"ios"`, `"android"` or `"web"` |
| `deviceLabel` | Device name or model on mobile; browser and OS (such as `Chrome on macOS`) on web |
| `enabled` | `true` or `false`, synced whenever the Settings switch changes |
| `userId` | Optional user identifier (`""` until the app calls `setUserId` after sign-in) |
| `registeredAt` | ISO-8601 UTC timestamp of the first registration on that install |
| `updatedAt` | Firestore server timestamp, refreshed on launch and toggle changes |

After sign-in, call `InstallRegistry.setUserId` on iOS and Android, or `setUserId` from `installs.ts` on web. The id is stored on the device and written on the next install sync, so `npm run notify -- --user` can target one person.

Toggling notifications off in Settings keeps the document and sets `enabled` to `false`. When FCM rotates a token on Android or web, the new document is written and the old token document is deleted. `firestore.rules` blocks client `get` and `list`. The document id must equal `token`, and a write may only set `token`, `platform`, `deviceLabel`, `enabled`, `userId`, `registeredAt`, and `updatedAt`. Delete also requires the stored `token` field to match the document id. Firestore rules cannot read an App Check token, so they do not gate writes on one. Existing projects pick up the corrected rules with `make migrate`, then Connect Firebase again so the rules are published. A debug build still prints an App Check debug token on first launch. Web also needs `VITE_FIREBASE_APPCHECK_SITE_KEY` in `apps/web/.env.local` if you later enforce App Check on Firestore in the Firebase console.

## Admin console and CLI sending

### Admin console

Run `npm run admin` to open the local dashboard at `http://localhost:4010` (set `ADMIN_PORT` to use another port). From there you can:

- Check Firebase connection status and connect or reconnect the project.
- View registered devices, filter by search query, platform, permission state or user, and select specific rows.
- Compose a notification with a live preview and send it to every enabled device, one platform from this project (`android`, `ios`, `web`), or the selected devices.
- Inspect delivery history stored in `<slug>_data_messages`, including targeted, sent, failed and removed counts plus per-device delivery results.

### Command line

`scripts/notify.mjs` sends notifications or cleans up stale installs from the terminal or CI:

```sh
# Broadcast to every enabled device active in the last 30 days
npm run notify -- "Order ready" "Your coffee is waiting at the counter."

# Target one platform, token or userId
npm run notify -- "Build ready" "Try the new Android beta." --platform android
npm run notify -- "Hello" "Direct test" --token "<fcm-token>"
npm run notify -- "Reminder" "Your table is ready." --user "user_123"

# Delete install rows not updated in the last 30 days
npm run notify -- --prune
```

`sendNotification` batches multicast sends in groups of 500, skips rows with `enabled !== true` or `updatedAt` older than 30 days, and deletes tokens that FCM reports as unregistered or invalid. The FCM data payload carries `id`, `kind`, `title`, `body`, `route`, `routeParams`, and `createdAt`, and the app upserts that row into the inbox. Each run is recorded in `<slug>_data_messages` with `platform`, `deviceLabel`, `ok`, and `error` per device. The history does not store the FCM token.

Agents follow `.geeknative/playbooks/notifications.md`.
