# geeknative-analytics

Analytics events for a geeknative app. App Rust calls `geeknative_analytics::track`, `geeknative_analytics::screen`, `geeknative_analytics::identify`, `geeknative_analytics::set_user_property`, `geeknative_analytics::reset`, and `geeknative_analytics::set_collection_enabled`. Cargo links this crate into `liblogic`. The iOS, Android, and web hosts fan each call out to the registered providers and return a JSON envelope through `geeknative-sdk-core`.

Install it from an app with `"logic": "shared"`:

```sh
npx geeknative add-package geeknative-analytics
```

From `logic/src/`:

```rust
use geeknative_analytics::AnalyticsValue;

geeknative_analytics::track("purchase", &[("item", AnalyticsValue::string("mug"))]).await?;
geeknative_analytics::screen("Home", &[]).await?;
geeknative_analytics::identify(Some("user-1")).await?;
geeknative_analytics::set_user_property("plan", AnalyticsValue::string("pro")).await?;
geeknative_analytics::set_collection_enabled(false).await?;
geeknative_analytics::reset().await?;
```

| Function | What it does |
|---|---|
| `track(name, params) -> Result<(), PluginError>` | Sends an event to every registered provider. |
| `screen(name, params) -> Result<(), PluginError>` | Sends a screen view. Google Analytics records `screen_view` with `screen_name`. |
| `identify(user_id) -> Result<(), PluginError>` | Sets the user id. `None` clears it. |
| `set_user_property(name, value) -> Result<(), PluginError>` | Sets one user property. |
| `reset() -> Result<(), PluginError>` | Clears identity on every provider. |
| `set_collection_enabled(enabled) -> Result<(), PluginError>` | While false, later events are dropped. Collection starts enabled. |

Event, param, and property names are 1 to 40 characters, start with a letter, and then use letters, digits, and underscores. A call carries at most 25 params. A string value is at most 100 characters. Param values are strings, numbers, or bools. No registered provider returns `not_configured`.

Google Analytics 4 is the built-in provider. Register another platform once, next to it. Call sites in `logic/src` stay the same.

iOS uses Firebase Analytics. Add `GoogleService-Info.plist`, call `FirebaseApp.configure()` if the app has not already, then:

```swift
AnalyticsPlugin.useGoogleAnalytics()
AnalyticsPlugin.use(MyProvider())
```

`useGoogleAnalytics()` does nothing until the default Firebase app exists.

Android uses `firebase-analytics`. The app module applies the Google services plugin and ships `google-services.json`. Then:

```kotlin
AnalyticsPlugin.useGoogleAnalytics(context)
AnalyticsPlugin.use(MyProvider())
```

Web uses gtag. Put the measurement id in the project-root `.env` as a public value, one line per environment, run `make gen`, and pass it once at startup:

```
GEEKNATIVE_PUBLIC_GA_MEASUREMENT_ID__development=G-DEV
GEEKNATIVE_PUBLIC_GA_MEASUREMENT_ID__staging=G-STAGING
GEEKNATIVE_PUBLIC_GA_MEASUREMENT_ID__production=G-PROD
```

`make gen` exposes that value as `AppConfig.gaMeasurementId`.

```js
import { configureGoogleAnalytics, registerAnalyticsProvider } from '@geeknative/analytics'

configureGoogleAnalytics(AppConfig.gaMeasurementId)
registerAnalyticsProvider(myProvider)
```

An empty measurement id does not inject gtag. It needs no permission.

`geeknative.module.json` is the index. Publish in this order: `geeknative-sdk-core`, this crate, the Swift package tag, the Android archive `dev.geeknative:analytics`, then `@geeknative/analytics` on npm.
