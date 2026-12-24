---
title: Platforms
description: How each of the three apps is built, laid out, tested and run.
---

Each app has its own `AGENTS.md` with these conventions, for agents working in that folder.

## iOS

**Stack:** SwiftUI and Observation (`@Observable`), iOS 17 and later. Swift 6 language mode, with code isolated to the main actor by default: background work is marked `nonisolated` or `@concurrent` explicitly. Swift Testing for tests. `InjectionLite` is linked for Debug simulator hot reload (`make run-ios HOT=1`) and compiles out of Release builds. Firebase (`FirebaseCore`, `FirebaseMessaging`, `FirebaseFirestore`) is linked for push registration and stays dormant until `GoogleService-Info.plist` is added.

**Project:** `apps/ios/App.xcodeproj` uses synchronized folders for `App/`, `AppTests/` and `AppUITests/`, so new files are picked up without editing `project.pbxproj`. Build settings live in `Config/*.xcconfig`:

| File | Contents |
|---|---|
| `Base.xcconfig` | Shared settings: deployment target, Swift version, concurrency |
| `Debug.xcconfig`, `Release.xcconfig` | Per-configuration settings, including the environment (`APP_ENVIRONMENT`) |
| `App.xcconfig` | The app target: Info.plist keys, app icon, accent color. Set `DEVELOPMENT_TEAM` here to run on a device. |
| `AppTests.xcconfig` | The unit test target |
| `AppUITests.xcconfig` | The UI test target (XCUITest), which launches the app and taps through it. Not main-actor isolated by default, so UI test methods are marked `@MainActor`. |
| `Identity.xcconfig` | Generated from `contracts/app.json` |

**Patterns:** a screen is `struct NotesScreen: View`; it holds the generated `@Observable final class NotesViewModel` in `@State`, and carries `@ObserveInjection private var injection` plus `.enableInjection()` (`Core/HotReload.swift`) so `make run-ios HOT=1` refreshes `body` in place. The view model owns `NotesStore`, copies each field from the `dispatch` step, writes a field only when that value changed, and performs effects. A view updates only for the fields it reads. Data goes through `protocol NotesRepository`; dependencies come from `@Environment(AppContainer.self)`. Navigation is one `NavigationStack` in `RootView`: add a case to `Route` and handle it in `navigationDestination`. Each screen has a `#Preview` using `AppContainer.preview()` or in-memory repositories.

**Environment:** `APP_ENVIRONMENT` is `development` in Debug and `production` in Release. It becomes an `APP_ENV_<name>` compilation condition that the generated `AppEnvironment.current` reads. See [.env](/docs/reference/contracts/#env).

**Appearance:** `RootView` applies the chosen appearance to the windows themselves, so sheets and alerts follow it too.

**Commands:** `make check-ios` (build, unit tests and UI tests on a simulator), `make run-ios` (`HOT=1` for live SwiftUI hot reload), `make run-all` (web, plus a key to launch this simulator), or `open apps/ios/App.xcodeproj`.

**Gotchas:** adding a Swift package changes the project file, so the agent asks you first.

## Android

**Stack:** Kotlin and Jetpack Compose with Material 3, Android 7.0 (API 24) and later, compiled against API 37. Navigation 3, ViewModel with StateFlow, coroutines and DataStore. AGP 9 with built-in Kotlin. JUnit and kotlinx-coroutines-test for unit tests.

**Build:** every dependency version is in `gradle/libs.versions.toml`. `app/build.gradle.kts` reads the application ID and version from `app/identity.properties`, generated from `contracts/app.json`. Gradle downloads JDK 21 for the build (`gradle/gradle-daemon-jvm.properties`), so any JDK 17 or later can start it.

**Environment:** debug builds use `development` and release builds use `production`, through `BuildConfig.APP_ENVIRONMENT`. Pass `-PappEnvironment=staging` to Gradle to change it.

**Package:** the Kotlin package is always `app`. The app's identity is its application ID, so renaming the app never moves code.

**Patterns:** a screen is `@Composable fun NotesScreen(...)`, with a stateless content composable below it for previews. The generated `NotesViewModel : ViewModel()` owns `NotesStore`, copies `state` from the `dispatch` step into `uiState: StateFlow<NotesUiState>` and one `StateFlow` per field, and performs effects. A hot screen collects the field flows. Collecting `uiState` recomposes when any field changes. Data goes through `interface NotesRepository`. Composables get dependencies from `LocalAppContainer.current`, and ViewModels are created with `viewModel { NotesViewModel(container.notesRepository) }`. Navigation is one Navigation 3 back stack: add an object to `Route`, an `entry<Route.Notes>` in `AppNavigation`, and push with `backStack.add(Route.Notes)`. Flows are collected with `collectAsStateWithLifecycle()`.

**Appearance:** `MainActivity` themes the whole app from the stored appearance, waits for it to load before the first frame, and keeps the system bar icons readable.

**Commands:** `make check-android` (build and unit tests), `make run-android` (`HOT=1` for live Compose hot reload on API 26 or later), `make run-all` (web, plus a key to launch this emulator or device), or open `apps/android` in Android Studio for previews.

## Web

**Stack:** React 19 on TanStack Start (server rendering), with TanStack Router file routes and TanStack Query. Tailwind CSS v4 with the generated tokens, typeface and icons (inline SVG components, no icon library). Strict TypeScript, Vite and Vitest. Supports Safari 16.4, Chrome 111 and Firefox 128 or later (Tailwind v4's minimum).

**Layout:** `router.tsx` creates the router with `{ queryClient, container }` as context. Each URL is a thin file in `routes/` that renders a feature's screen; `routes/__root.tsx` is the HTML shell and mounts `core/navigation/SiteHeader.tsx`. The header is the only web navigation: the app name links to Home on the leading edge, extra destinations sit on the trailing edge of that header on a wide window (before Settings), and below `md` a **leading** hamburger opens a **left** drawer (with a close button) with the same list (not a sidebar, not a bottom bar, not a second copy). Screen content uses `Page` for a centered readable column or `width="full"` for grids. Features live in `features/<name>/`.

**Patterns:** `NotesScreen` wraps with the generated `NotesViewModelProvider`, reads fields with `useNotesState(selector)`, and sends actions with `useNotesActions()`. The provider owns `NotesStore` and does not subscribe to state. A selector should return a field or a primitive. Stored input is read with TanStack Query. Data goes through a `NotesRepository` interface. Dependencies come from router context: `useRouteContext({ from: '__root__' }).container`. Styling uses token classes (`bg-surface`, `p-lg`), not arbitrary values. For complex primitives (dialogs, menus, popovers), shadcn/ui fits: the tokens already map onto its CSS variables.

**Server rendering:** code that uses browser APIs (localStorage, window) also runs safely on the server. Server functions and API routes are only for web-only concerns. The stored appearance is applied by a small script before the first paint, so there's no flash of the wrong theme.

**Environment:** the generated `environment` comes from `VITE_APP_ENVIRONMENT`, or `development` when serving and `production` when built.

**Secrets:** `AppSecrets` from `generated/secrets.server.ts` reads `process.env` on the server and throws in the browser. Use it only in server functions and API routes.

**Commands:** `make check-web` (type-check, unit tests and a production build), `make run-web` (dev server at `http://localhost:3000`), and `make run-all` (that server, with keys to launch iOS and Android from the same terminal).
