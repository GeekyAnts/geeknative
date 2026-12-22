<!-- geeknative:begin (managed by geeknative: replaced on upgrade. Add your own rules under "Project rules" at the end.) -->
# iOS app (SwiftUI)

Read the root AGENTS.md first. This file covers how the iOS app is built.

## Stack

- SwiftUI and Observation (`@Observable`), iOS 17 and later (Observation's minimum).
- Swift 6 language mode. Code is main-actor isolated by default; mark background work `nonisolated` or `@concurrent` explicitly.
- Swift Testing (`import Testing`) for tests.
- `InjectionLite` is linked for Debug simulator hot reload (`make run-ios HOT=1`) and compiles out of Release builds. Add no other third-party dependencies unless the user asks for one.

## Layout

```
apps/ios/
  App.xcodeproj         Rarely edited. App/, AppTests/ and AppUITests/ are synchronized folders:
                        new files are picked up automatically. Never add files to project.pbxproj.
  Config/               Build settings as .xcconfig files. Identity.xcconfig is generated.
  App/
    AppMain.swift       @main: creates AppContainer and shows RootView
    Core/               AppContainer, RootView, HotReload, Navigation/Route.swift, DesignSystem/
    Features/<Name>/    <Name>Screen.swift, generated <Name>ViewModel.swift and the repository interface, <Name>Repository.swift (implementations), models
    Generated/          From contracts/, assets/, and the Rust store by `make gen`. Never edit. The app icon is AppIcon.xcassets.
    Resources/          Assets.xcassets
  AppTests/             Swift Testing tests, named after acceptance criteria
  AppUITests/           XCUITest tests that launch the app and tap through it, for (ui) criteria
```

## Patterns

Same names and responsibilities as the Android and web apps.

| Concept | iOS |
|---|---|
| Screen | `struct NotesScreen: View` in Features/Notes/ |
| State and actions | Generated `@Observable final class NotesViewModel` in `Features/Notes/`, held in `@State` by its screen. It owns `NotesStore`, copies each field from `state()` after `dispatch`, and writes a field only when that value changed. It performs `NotesEffect`s. It does not compute the next state. A view updates only for the fields it reads. |
| Data | `protocol NotesRepository`, plus implementations such as `UserDefaultsNotesRepository` and `InMemoryNotesRepository` |
| Dependencies | `AppContainer`, read with `@Environment(AppContainer.self)`; `.live()` for the app, `.preview()` for previews and tests |
| Navigation | Add a case to `Route` and handle it in RootView's `navigationDestination` |
| Copy | `Strings.notesEmptyTitle` (generated) |
| Colors, spacing, radii, icon sizes, type | `AppColors.primary`, `AppSpacing.md`, `AppRadius.lg`, `AppIconSize.md`, `AppSize.touchTarget`, `AppTypography.title` (generated; the typeface comes with it) |
| Motion and shadows | `withAnimation(AppMotion.reduced(AppMotion.snappy, reduceMotion))` with `@Environment(\.accessibilityReduceMotion)`, `AppMotion.standard(AppMotion.fast)`; `.shadow(AppElevation.low)`. Never raw durations, curves or shadow values. |
| Icons | `Image(AppIcon.settings)` (generated template images in Icons.xcassets; color with `.foregroundStyle`) |
| Images, video, documents | `AppAssets.images.logo` (a file URL; `UIImage(contentsOfFile:)`, `AVPlayer`, `PDFDocument`) |
| Config | `AppConfig.apiBaseUrl`, `AppEnvironment.current` (generated from .env) |
| HTTP API | Local repositories are the live backend until a server exists. When an OpenAPI document is dropped in, `geeknative import-api` writes the call in `core/crates/services/src/api/endpoints`. After `make gen`, call the exported function in `Logic.swift` (`getStory`), and only after `apiBaseUrl` is set. |
| WebSocket | `LogicRealtime` in Core/. Rust (`sdk::ws`) owns auth, resume, heartbeat, and reconnect. The app opens the socket. `AppContainer.live()` calls `start()`. `scenePhase` sends `background` and `foreground`. The repository calls `setAuthToken` when it stores or clears the session token, drains `takeEvents()` from `onEvents`, and calls `stop()` to disconnect. Screens and view models do not open the socket. Set `wsUrl` and `realtimeEnabled` in `contracts/config.json`. |
| Secrets | `AppSecrets.mapsApiKey` (generated from .env, git-ignored; never commit values) |
| Test IDs | `.accessibilityIdentifier("notes.addButton")` |

Follow Features/Settings as the reference implementation.

## Rules

- Never hardcode user-facing text, colors or spacing. Add them to contracts/ and run `make gen`.
- Prefer native components and behavior: `NavigationStack`, `Form`, `List`, toolbar items, sheets and swipe actions. Icons and the typeface come from the contracts (`AppIcon`, `AppTypography`), not from SF Symbols or `.system` fonts, so they match the other platforms. DESIGN.md says what else must match.
- Support Dynamic Type, dark mode and VoiceOver: icon-only buttons need an accessibility label from Strings.
- Give each screen a `#Preview` that uses `AppContainer.preview()` or in-memory repositories, and include `@ObserveInjection private var injection` plus `.enableInjection()` at the end of `body` so `make run-ios HOT=1` refreshes it in place.
- Name tests after acceptance criteria: `@Test("AC-notes-2: ...")`. A criterion marked (ui) needs a UI test in AppUITests/ that finds views by test ID and taps them; put its ID in the activity name: `XCTContext.runActivity(named: "AC-notes-2: ...")`. Mark UI test methods `@MainActor`. On iOS 26 and later, a `.confirmationDialog` shows as a popover anchored to its button, without a Cancel button, and its actions can match twice: tap `app.buttons["<id>"].firstMatch`, and dismiss it by tapping outside the popover (`app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()`).

## Commands

- `make build-ios`: compiles the app for the simulator. No tests. Use this while editing. Full log: .geeknative/logs/ios-build.log.
- `make check-ios`: builds the app and runs the tests on a simulator. Full log: .geeknative/logs/ios.log. The lead runs this once at the end.
- `make run-ios`: builds, installs and launches the app on a simulator, then streams its logs until Ctrl-C. A shared-logic failure prints `logic:` with the Rust file, line, and trace, and a debug build shows that report on screen.
- `make run-ios HOT=1`: launches with live SwiftUI hot reload and watches `apps/ios/App` until Ctrl-C. Edits inside view `body` methods reload in place. New Swift files, string catalogs, asset catalogs, and `Info.plist` fall back to an incremental rebuild and relaunch. Xcode project setting changes still need a full `make run-ios`.
- `open apps/ios/App.xcodeproj` opens it in Xcode.

## Gotchas

- Don't edit project.pbxproj to add files or folders. To change a build setting, edit Config/*.xcconfig.
- The project already links the local `GeeknativePackages` Swift package. `geeknative add-package` rewrites `GeeknativePackages/Package.swift`. Do not add another package reference to project.pbxproj.
- To run on a device, set `DEVELOPMENT_TEAM` in Config/App.xcconfig.
- Debug builds use the `development` environment and Release builds use `production` (`APP_ENVIRONMENT` in Config/Debug.xcconfig and Release.xcconfig). To build another one: `xcodebuild APP_ENVIRONMENT=staging`.
<!-- geeknative:end -->

## Project rules

<!-- Your iOS-specific rules. They override the defaults above, and geeknative upgrades never touch them. -->
