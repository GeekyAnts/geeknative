# geeknative-devtools

UI execution tracking for a geeknative app. Screens call the native `DevTools.track` API. Cargo links `geeknative-devtools` into `liblogic` so `snapshot`, `reset`, `pause`, and `resume` can read the same host collector. Recording stays in process. It does not go through UniFFI or WASM.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-devtools
```

Call `track` at the start of a named body. Prefer `measure` when the body can be wrapped, so the collector stores a duration. `instanceId` defaults to the component name. `reason` defaults to `unknown`. Debug builds record. Release builds record nothing.

```swift
DevTools.measure("HomeScreen") {
    // SwiftUI body
}
```

```kotlin
DevTools.track("HomeScreen")
```

```ts
import { track } from '@geeknative/devtools'
track('HomeScreen')
```

Mount `DebugOverlay` next to the existing debug error panel: `RootView` on iOS, `MainActivity` on Android, and `AppShell` on web. The overlay samples the collector on a timer and shows overview counts, component rows, the slow list, recent history, search, sort, instance rows, pause, and reset. Release builds render nothing.

`hot_reload` is counted only from real lifecycle signals: InjectionLite or `GEEKNATIVE_HOT_RELOAD=1` on iOS, an Android HOT session, and a Vite HMR update on web. Every other execution stays `unknown`.

From a feature crate:

```rust
let metrics = geeknative_devtools::snapshot().await?;
geeknative_devtools::pause().await?;
geeknative_devtools::resume().await?;
geeknative_devtools::reset().await?;
```

| Function | What it does |
|---|---|
| `snapshot() -> Result<Snapshot, PluginError>` | Current totals, component rows, and recent history. |
| `pause() -> Result<(), PluginError>` | Stops recording. Existing metrics stay. |
| `resume() -> Result<(), PluginError>` | Records again after `pause`. |
| `reset() -> Result<(), PluginError>` | Clears every counter and the recent history. |

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:devtools`, then `@geeknative/devtools` on npm.
