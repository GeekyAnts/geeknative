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
| `deliverAt` | When to hand it to the OS. Null means inbox only. |
| `deliveredAt` | Set by `deliverDue` after the OS has been asked once. |

Stored under `notifications.inbox`. The device preference is `notifications.enabled`, `on` or `off`, default `off`.

`list` returns unread first, then newest `createdAt`.

## Local or remote

`AppContainer` starts with the local repository (UserDefaults, DataStore, localStorage). That is the live inbox until a server exists.

When a server exists:

1. Put this feature's paths in `contracts/api/notifications.json` and run `make gen`. The payloads use the fields above.
2. Write a `NotificationGateway` that calls the generated client (`ApiNotifications`, or the web exports from `#/generated/api/notifications`).
3. In `AppContainer` only, construct `RemoteNotificationsRepository` with that gateway and the **local** repository as the preference store. The on/off switch stays on the device.
4. Leave screens and view models on `NotificationsRepository`.

## What a feature does

- Create or refresh a row with `upsert`.
- The live local repository already schedules a system notification when the preference is `on`. iOS and the web do not show that banner while the app is on screen. A tap opens this app. A `route` of `settings` opens Settings; any other route opens Home.
- `dismiss` cancels that system notification. Turning the Settings switch off cancels them. The switch is where the app asks for permission.

Push (APNs, FCM, web push) is sent outside the app code through Firebase Cloud Messaging. When a remote inbox gateway is also used, the server can write the same notification into the inbox so the in-app list and the system banner match.

## Firebase push and install registry

Every generated project ships device install registration, automated Firebase provisioning, a CLI sender, and a local admin dashboard. Without the Firebase config files (`apps/ios/App/GoogleService-Info.plist`, `apps/android/app/google-services.json`, `apps/web/.env.local`), registration no-ops and the local inbox still works.

- **Collection name:** `make gen` derives `<slug>_data` from `contracts/app.json` `name` and generates `AppIdentity.installsCollection` (iOS and web) and `AppIdentity.INSTALLS_COLLECTION` (Android).
- **Install row:** keyed by the FCM `token`, with `token`, `platform` (`ios`, `android`, `web`), `deviceLabel`, `enabled`, `userId`, `registeredAt`, and `updatedAt` (`InstallRegistry.swift`, `InstallRegistry.kt`, `apps/web/src/features/notifications/installs.ts`).
- **Lifecycle:** first launch with Firebase configured prompts for permission and writes the row. Flipping the Settings switch calls `InstallRegistry.sync` / `syncInstall` to update `enabled` while keeping the document. Token rotation on Android and web writes the new token document and deletes the previous one. `firestore.rules` allows client writes to `*_data` and denies client reads.
- **Connect:** after a one-time `npx firebase-tools login`, run `npm run admin` (`http://localhost:4010`) and choose **Connect Firebase** (runs `scripts/connect-firebase.mjs`). It creates or reuses `.firebase/project.json`, registers Android, iOS and web apps, writes their config files and `.firebase/service-account.json`, provisions Firestore, and deploys `firestore.rules`. (iOS push still needs an APNs `.p8` key uploaded to Firebase.)
- **Send and history:** send from `npm run admin` or `npm run notify -- "Title" "Body" [--platform android|ios|web] [--token TOKEN] [--user USER_ID]`. `npm run notify -- --prune` deletes rows inactive for more than 30 days. Unregistered tokens are removed automatically on send, and delivery runs are logged to `<slug>_data_messages`.
