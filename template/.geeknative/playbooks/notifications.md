# Playbook: notifications

The starter already has the inbox. Use it. Do not invent a second notification model, and do not call the platform notification center from a feature.

## The record

Every notification is the same JSON object on iOS, Android and web:

| Field | Meaning |
|---|---|
| `id` | Stable id. Upserting the same id replaces the row. |
| `kind` | A feature name, like `reservation.reminder`. |
| `title`, `body` | Already rendered copy. Build them from `contracts/strings`, then store the result. |
| `createdAt` | ISO-8601 UTC. |
| `readAt` | ISO-8601 UTC, or null when unread. |
| `route`, `routeParams` | Where a tap goes. `route` is a screen the navigation spec already has. `routeParams` is a map of strings. Both may be null / empty. |
| `deliverAt` | When to present it. Null means inbox only: no banner and no OS notification. |
| `deliveredAt` | Set by `deliverDue` after the presenter has run once. |

Stored under `notifications.inbox`. The device preference is `notifications.enabled`, `on` or `off`, default `off`.

`list` returns unread first, then newest `createdAt`.

## Local or remote

`AppContainer` starts with the local repository (UserDefaults, DataStore, localStorage). That is the live inbox until a server exists.

When a server exists:

1. Drop this feature's paths in an OpenAPI document and run `geeknative import-api`. The operations land in `core/crates/services/src/api/endpoints` and the payloads in `dto`. The payloads use the fields above. Then run `make gen`.
2. Write a `NotificationGateway` that calls the exported function.
3. In `AppContainer` only, construct `RemoteNotificationsRepository` with that gateway and the **local** repository as the preference store. The on/off switch stays on the device.
4. Leave screens and view models on `NotificationsRepository`.

## What a feature does

- Create or refresh a row with `upsert`. Same `id` replaces the row, so a socket event and a later push do not create two notices.
- Set `deliverAt` when the row should notify (now, or `createdAt`). Leave `deliverAt` null for a silent inbox row.
- The starter presenter chooses the surface. While the app is on screen, a due row shows the in-app banner. When the app is off screen, it posts an OS notification, if `notifications.enabled` is `on`. Features do not call the notification center.
- Add new tap routes to the map in `NotificationRoutes` (iOS and Android) or `openNotificationRoute` (web). The starter opens Settings for `settings`. `home` or an unknown route opens Home. Pass `routeParams` through even when the starter ignores them.
- After sign-in, call `InstallRegistry.setUserId` (web: `setUserId` in `installs.ts`) so `npm run notify -- --user` and a chat server can target one person. The default remains `""`.
- When the open screen already shows that `route` and `routeParams`, set the suppress hook (`NotificationPresentation.shouldSuppress`) so neither surface is shown.
- `dismiss` cancels a scheduled system notification. Turning the Settings switch off cancels them and stops the banner.
- The first launch asks for permission once, when the system status is still "not asked". Allow sets `notifications.enabled` on and registers the install. Deny leaves it off and does not ask again. Settings changes it later: the switch requests permission only while the system will still show the prompt. A denial on iOS or Android opens the system notification settings. On web a denial cannot be prompted again, and the switch stays off.

Push (APNs, FCM, web push) is sent outside the app code through Firebase Cloud Messaging. The app upserts the same inbox row. A background FCM `notification` payload may be shown by the OS. A foreground push uses the in-app banner. When a remote inbox gateway is also used, the server can write the same notification into the inbox so the stored row and the presented surface match.

## Firebase push and install registry

Every generated project ships device install registration, automated Firebase provisioning, a CLI sender, and a local admin dashboard. Without the Firebase config file for that app (`apps/ios/App/GoogleService-Info.plist`, `apps/android/app/google-services.json`, or `apps/web/.env.local`), registration no-ops and the local inbox still works. Connect Firebase only for the platforms in `contracts/app.json`.

- **Collection name:** `make gen` derives `<slug>_data` from `contracts/app.json` `id` and generates `AppIdentity.installsCollection` (iOS and web) and `AppIdentity.INSTALLS_COLLECTION` (Android). `com.acme.notes` becomes `com_acme_notes_data`.
- **Install row:** keyed by the FCM `token`, with `token`, `platform` (`ios`, `android`, `web`), `deviceLabel`, `enabled`, `userId`, `registeredAt`, and `updatedAt` (`InstallRegistry.swift`, `InstallRegistry.kt`, `apps/web/src/features/notifications/installs.ts`). Call `setUserId` after login; the next sync writes it.
- **Lifecycle:** first launch with Firebase configured asks once. Allow writes the row with `enabled: true`. Deny does not ask again. The Settings switch calls `InstallRegistry.sync` / `syncInstall` to update `enabled`. Token rotation on Android and web writes the new token document and deletes the previous one. `firestore.rules` denies client reads. The document id must be the token, and the written fields are only `token`, `platform`, `deviceLabel`, `enabled`, `userId`, `registeredAt`, and `updatedAt`. A delete also requires the stored `token` field to match that id.
- **Push payload:** `npm run notify` and the admin send include `id`, `kind`, `title`, `body`, `route`, `routeParams`, and `createdAt` in the FCM data payload. The app upserts that row into the inbox. Delivery history stores `platform`, `deviceLabel`, `ok`, and `error`, not the FCM token.
- **Connect:** after a one-time `npx firebase-tools login`, run `npm run admin` (`http://localhost:4010`) and choose **Connect Firebase** (runs `scripts/connect-firebase.mjs`). It creates or reuses `.firebase/project.json`, registers a Firebase app for each platform in `contracts/app.json`, writes that platform's config file and `.firebase/service-account.json`, provisions Firestore, and deploys `firestore.rules`. After `geeknative add` brings in another platform, connect again. (iOS push still needs an APNs `.p8` key uploaded to Firebase.)
- **Send and history:** send from `npm run admin` or `npm run notify -- "Title" "Body" [--platform android|ios|web] [--token TOKEN] [--user USER_ID]`. `npm run notify -- --prune` deletes rows inactive for more than 30 days. Unregistered tokens are removed automatically on send, and delivery runs are logged to `<slug>_data_messages`.
