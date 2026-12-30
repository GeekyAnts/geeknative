---
title: Architecture
description: The mirrored architecture every geeknative app follows, with the same names on iOS, Android and web.
---

Each app is idiomatic for its platform, but all three share one structure and one vocabulary. An agent that knows where something lives in one app knows where it lives in the other two.

## The same concepts, in each platform's idiom

| Concept | iOS | Android | Web |
|---|---|---|---|
| Screen | `struct NotesScreen: View` | `@Composable fun NotesScreen(...)` | `NotesScreen` component, rendered by `routes/notes.tsx` |
| State and actions | `@Observable final class NotesViewModel` publishing each field from `dispatch`'s `step.state` | `NotesViewModel : ViewModel()` with `uiState` and one `StateFlow` per field | `NotesViewModelProvider`, `useNotesState(selector)`, and `useNotesActions()` |
| Data | `protocol NotesRepository` | `interface NotesRepository` | `interface NotesRepository` |
| Dependencies | `AppContainer`, from `@Environment(AppContainer.self)` | `AppContainer`, from `LocalAppContainer.current` | `AppContainer`, from router context |
| Navigation | A case in the `Route` enum | An object in the `Route` sealed interface | A file in `routes/` |
| Copy | `Strings.notesEmptyTitle` | `stringResource(R.string.notes_empty_title)` | `strings.notesEmptyTitle` |
| Colors, spacing, radii, icon sizes, type | `AppColors.primary`, `AppSpacing.md`, `AppRadius.lg`, `AppIconSize.md`, `AppTypography.title` | `AppTheme.colors.primary`, `AppSpacing.md`, `AppRadius.lg`, `AppIconSize.md`, `AppTypography.title` | `bg-primary`, `p-md`, `rounded-lg`, `size-icon-md`, `text-title` |
| Icons | `Image(AppIcon.settings)` | `Icon(AppIcons.settings, ...)` | `<AppIcons.settings className="size-icon-md" />` |
| Test IDs | `.accessibilityIdentifier("notes.addButton")` | `Modifier.testTag("notes.addButton")` | `data-testid="notes.addButton"` |
| Tests | Swift Testing: `@Test("AC-notes-2: ...")` | JUnit: ``fun `AC-notes-2 ...`()`` | Vitest: `test('AC-notes-2: ...')` |

## The reference feature: Settings

The starter Settings screen (appearance and app version) is built the same way on every platform. New features copy its patterns.

| | iOS | Android | Web |
|---|---|---|---|
| Screen | `SettingsScreen.swift` | `SettingsScreen.kt` | `SettingsScreen.tsx` |
| State | `Features/Settings/SettingsViewModel.swift` | `features/settings/SettingsViewModel.kt` | `features/settings/settingsViewModel.ts` |
| Data | `SettingsRepository.swift` (`UserDefaultsSettingsRepository`, `InMemorySettingsRepository`) | `SettingsRepository.kt` (`DataStoreSettingsRepository`, `InMemorySettingsRepository`) | `SettingsRepository.ts`, `LocalStorageSettingsRepository.ts`, `InMemorySettingsRepository.ts` |
| Model | `Appearance` from `core/crates/modules/settings`, via `Logic.swift` | `Appearance` from `core/crates/modules/settings`, via `Logic.kt` | `Appearance` from `core/crates/modules/settings`, via the wasm module |
| Tests | `AppTests/SettingsTests.swift` | `SettingsTest.kt` | `settings.test.ts` |

The stored data matches too: every app stores the appearance under the key `settings.appearance`, as `system`, `light` or `dark`. `settings_load` and `settings_reduce` in `core/crates/modules/settings` decide the default, the selection, and the value to save. `SettingsStore` keeps the current snapshot. `lib.rs` re-exports that module, and `make gen` still builds one library. It writes each view model beside that feature's screen. The view models call `dispatch`, copy each field from the returned step's `state`, write a field only when that value changed, and perform the effects. They do not parse the stored string themselves. Screens call that generated view model.

## Dependencies: a hand-written AppContainer

Every app wires its dependencies by hand in an `AppContainer`, with no dependency injection framework.

- **iOS:** `AppContainer.live()` at launch, put in the SwiftUI environment. `AppContainer.preview()` uses in-memory repositories for previews and tests.
- **Android:** `AppContainer.live(context)` in the `Application` class, provided to composables through `LocalAppContainer`. ViewModels are created with `viewModel { SettingsViewModel(container.settingsRepository) }`. `AppContainer.preview()` is for previews and tests.
- **Web:** `createAppContainer()` in `router.tsx`, passed to every route through router context with the TanStack Query client.

The same idea appears in all three apps, and Gradle builds stay free of annotation processing.

## Data and the API contract

Local repository implementations are the live backend: UserDefaults on iOS, DataStore on Android, localStorage on web (or in-memory / on-disk JSON). When a hosted backend is planned, drop its OpenAPI document and run `geeknative import-api`. That writes the models in `core/crates/services/src/api/dto` and the HTTP functions in `endpoints`. They call `crate::api::client`. Add `GEEKNATIVE_PUBLIC_API_BASE_URL__<environment>` in `.env`, run `make gen`, call the exported function from a repository, and swap that repository in `AppContainer`. Screens and view models don't change.

On the web, TanStack Start's server functions and API routes are only for web-only concerns (rendering, cookies, SEO). Logic the mobile apps need too goes through repositories, so a future backend can serve all three apps.

## Notifications

The starter includes `NotificationsRepository` on all three platforms alongside Firebase Cloud Messaging install registration (`InstallRegistry` on iOS and Android, `registerWebPush` / `syncInstall` on web). The local repository stores the inbox (UserDefaults, DataStore, localStorage) and the device preference `notifications.enabled`. The presenter shows a due row as an in-app banner while the app is on screen, or as an OS notification when it is not. `RemoteNotificationsRepository` keeps that preference locally and stores the same rows through a gateway once `geeknative import-api` has written the notification operations and `apiBaseUrl` exists. When Firebase is connected through `npm run admin`, devices register tokens into Firestore (`AppIdentity.installsCollection` / `INSTALLS_COLLECTION`) so `npm run admin` and `npm run notify` can send push notifications across iOS, Android and web. After sign-in the app may call `setUserId` so those sends can target one person. See [Notifications](/docs/concepts/notifications/).

## Native, not identical

| Same on every platform | Native to each platform |
|---|---|
| Features, flows and data | Navigation chrome (navigation bar, top app bar, site header) |
| Copy | Controls: pickers, switches, radio lists, segmented controls |
| Colors, spacing, radii, icon sizes and type scale | Gestures, haptics and transitions |
| The typeface (Inter by default), including navigation bar titles | Back buttons, tab bars and other system controls |
| Icons: the same Lucide drawing everywhere | Chrome icons like the iOS back chevron |
| Screen structure and content order | Sheets, dialogs and menus |
| Accessibility labels and test IDs | |
