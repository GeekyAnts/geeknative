---
title: Contracts
description: The format of every file in contracts/, its validation rules, and the code it generates on each platform.
---

`contracts/` holds everything that must be identical in all three apps. `make gen` validates it and generates platform code. Generated files are committed and never edited by hand.

## app.json

```json
{
  "name": "GeekNative",
  "id": "com.example.geeknative",
  "version": "1.0.0",
  "build": 1,
  "defaultLocale": "en",
  "consistency": "adapted",
  "platforms": ["ios", "android", "web"],
  "logic": "shared",
  "orientation": "default",
  "userInterfaceStyle": "automatic",
  "icon": {
    "image": "icon.png",
    "ios": { "image": "icon.png" },
    "android": { "image": "icon.png" },
    "web": { "favicon": "icon.png" }
  },
  "ios": {
    "bundleIdentifier": "com.example.geeknative",
    "buildNumber": 1,
    "deploymentTarget": "17.0"
  },
  "android": {
    "package": "com.example.geeknative",
    "versionCode": 1,
    "minSdkVersion": 24,
    "targetSdkVersion": 37,
    "allowBackup": true,
    "softwareKeyboardLayoutMode": "resize"
  },
  "web": {
    "name": "GeekNative",
    "lang": "en"
  }
}
```

| Field | Rule | Becomes |
|---|---|---|
| `name` | Not empty; no `$`, `//` or line breaks | Display name on iOS and Android. The web title, unless `web.name` is set |
| `id` | Reverse-DNS, like `com.acme.notes` | iOS bundle ID and Android application ID, unless a platform override is set |
| `version` | Like `1.0.0` | iOS marketing version, Android `versionName` |
| `build` | A whole number, 1 or more | iOS build number and Android `versionCode`, unless a platform override is set |
| `defaultLocale` | A language code like `en` or `pt-BR`; defaults to `en` | The source locale for strings, and the web document language unless `web.lang` is set |
| `consistency` | `"strict"` or `"adapted"`; defaults to `"adapted"` | How closely the apps in `platforms` must match. `strict`: same features, screens and behavior, no `n/a`, native controls. `adapted`: same flows, data, copy and brand; `n/a` is allowed. See AGENTS.md, Consistency. |
| `platforms` | `"ios"`, `"android"`, and `"web"`, at least one; defaults to all three | Which apps this project maintains. `make gen` writes code only for these, and `make check` builds only these. Set at `geeknative create`. Add one later with `geeknative add`. |
| `logic` | `"native"` or `"shared"`; a missing field means `"shared"` | Where product state lives. `shared` keeps `core/` and the generated view models. `native` implements the view model in each app and rejects `"sdks"`. `create` writes the field. Change it later with `geeknative logic`. |
| `description` | Optional single line | `AppIdentity.description`. The web meta description, unless `web.description` is set |
| `scheme` | Optional URL scheme, or a list of them, like `"myapp"` | iOS URL type and an Android `VIEW` intent filter |
| `orientation` | `"default"`, `"portrait"`, or `"landscape"`. Defaults to `"default"` | iOS supported orientations and the Android activity orientation |
| `userInterfaceStyle` | `"automatic"`, `"light"`, or `"dark"`. Defaults to `"automatic"` | iOS `UIUserInterfaceStyle` when it is not automatic |
| `splash` | Optional `{ "image": "splash.png", "resizeMode": "contain" }` | `image` is a PNG under `assets/`. iOS launch image and the Android 12 splash icon. `resizeMode` is `"contain"` or `"cover"` |
| `icon` | Optional object naming PNGs under `assets/` | Which files `make gen` draws into the launcher icons. Omitted, it uses `icon.png` |
| `sdks` | Package ids installed with `geeknative add-package`. Each id must appear in `contracts/packages.json`. | `AppSdks` registers that package's host. `make gen` adds the crates.io dependency. |

`icon` names source files. The pixels stay in `assets/`.

| Field | Default | Use |
|---|---|---|
| `icon.image` | `icon.png` | Shared source for iOS, the Android legacy launcher, and the favicon |
| `icon.ios.image` | `icon.image` | iOS AppIcon |
| `icon.android.image` | `icon.image` | Android legacy launcher |
| `icon.android.foregroundImage` | `android/foreground.png` | Adaptive foreground. Set it together with `backgroundImage` |
| `icon.android.backgroundImage` | `android/background.png` | Adaptive background |
| `icon.android.monochromeImage` | `android/monochrome.png` | Adaptive monochrome. Needs both layers |
| `icon.web.favicon` | drawn from `icon.image` | Favicon source |

A path other than the default files must exist. A missing `icon.png`, or a missing default Android layer, leaves the current launcher icon in place.

Platform objects override the shared fields. Each key is optional.

| Field | Default | Becomes |
|---|---|---|
| `ios.bundleIdentifier` | `id` | iOS bundle ID |
| `ios.buildNumber` | `build` | iOS build number |
| `ios.deploymentTarget` | `"17.0"` | iOS deployment target |
| `ios.infoPlist` | none | Extra Info.plist keys, merged into the app target |
| `ios.entitlements` | none | `App.entitlements` |
| `ios.googleServicesFile` | none | Relative path to `GoogleService-Info.plist` |
| `android.package` | `id` | Android application ID. The Kotlin package stays `app` |
| `android.versionCode` | `build` | Android `versionCode` |
| `android.minSdkVersion` | `24` | `minSdk`. Must be 24 or more |
| `android.targetSdkVersion` | `37` | `targetSdk`. Must be at least `minSdkVersion` |
| `android.permissions` | none | Extra `<uses-permission>` entries |
| `android.blockedPermissions` | none | The same permissions removed from the merged manifest |
| `android.allowBackup` | `true` | `android:allowBackup` |
| `android.softwareKeyboardLayoutMode` | `"resize"` | `"resize"` or `"pan"` |
| `android.intentFilters` | none | Extra intent filters on `MainActivity` |
| `android.googleServicesFile` | none | Relative path to `google-services.json` |
| `web.name` | `name` | Browser title and web `AppIdentity.name` |
| `web.lang` | `defaultLocale` | `<html lang>`. It does not change which strings file is the source |
| `web.shortName` | `web.name` | PWA `short_name`. Setting it writes `manifest.webmanifest` |
| `web.description` | `description` | Web meta description. Setting it writes the manifest |
| `web.display` | none | `"standalone"`, `"fullscreen"`, `"minimal-ui"`, or `"browser"` |
| `web.startUrl` | none | PWA start path, such as `"/"` |
| `web.scope` | none | PWA scope, a path starting with `"/"` |
| `web.dir` | none | `"auto"`, `"ltr"`, or `"rtl"` |

`web.shortName`, `web.description`, `web.display`, `web.startUrl`, `web.scope`, or `web.dir` writes `apps/web/public/manifest.webmanifest`. The page links it only then.

In code: `AppIdentity.name` and `AppIdentity.version` (iOS), `AppIdentity.NAME` and `AppIdentity.VERSION` (Android), `AppIdentity.name` and `AppIdentity.version` (web). On each platform, `id` and `build` are that platform's resolved values. Web also has `lang`. Each platform also has `installsCollection` (`INSTALLS_COLLECTION` on Android): `<slug>_data` derived from `id` (for example `"com.example.bottle"` becomes `"com_example_bottle_data"`), used for [Firebase push installs](/docs/concepts/notifications/#device-registration).

## packages.json

Written by `geeknative add-package`. A missing file means no capability packages.

```json
{
  "packages": [
    {
      "id": "location",
      "rust": { "crate": "geeknative-location", "version": "0.1.0", "sdkCore": "0.1.0" },
      "npm": { "name": "@geeknative/location", "version": "0.1.0" },
      "ios": { "url": "https://github.com/GeekyAnts/geeknative-location", "from": "0.1.0", "product": "GeeknativeLocation", "type": "LocationPlugin" },
      "android": { "coordinate": "dev.geeknative:location:0.1.0", "type": "dev.geeknative.location.LocationPlugin" },
      "methods": ["request_permission", "get_current_location", "get_permission", "get_last_known_location"]
    }
  ]
}
```

`rust.sdkCore` must match the `geeknative-sdk-core` version shipped with the CLI. `make gen` does not copy plugin source into the app. It imports the types named here.

## tokens.json

```json
{
  "color": {
    "primary": { "light": "#4F46E5", "dark": "#A5B4FC" },
    "onPrimary": { "light": "#FFFFFF", "dark": "#1E1B4B" }
  },
  "spacing": { "xs": 4, "sm": 8, "md": 12, "lg": 16, "xl": 24, "xxl": 32 },
  "radius": { "sm": 6, "md": 10, "lg": 16, "full": 9999 },
  "icon": { "sm": 16, "md": 24, "lg": 32 },
  "size": { "touchTarget": 48 },
  "motion": {
    "duration": { "fast": 150, "normal": 250 },
    "easing": { "standard": [0.2, 0, 0, 1] },
    "spring": { "snappy": { "duration": 300, "bounce": 0.15 } }
  },
  "elevation": {
    "low": { "y": 1, "blur": 3, "opacity": 0.12 },
    "brand": { "y": 8, "blur": 24, "opacity": 0.3, "color": "primary" }
  },
  "typography": {
    "title": { "size": 20, "lineHeight": 26, "weight": 600, "ios": "title3", "android": "titleLarge" }
  },
  "font": {
    "family": "Inter",
    "files": { "400": "Inter-Regular.ttf", "600": "Inter-SemiBold.ttf" }
  }
}
```

**Names** are camelCase letters and digits starting lowercase, and can't be reserved words in Swift, Kotlin or TypeScript (like `default` or `class`).

**Colors** are `#RRGGBB` or `#RRGGBBAA`. `dark` is optional and defaults to `light`. These colors are required: `background`, `onBackground`, `surface`, `onSurface`, `surfaceVariant`, `onSurfaceVariant`, `primary`, `onPrimary`, `outline`, `error` and `onError`. You can add more.

**Spacing, radius, icon and size** values are numbers of points (iOS), dp (Android) or pixels (web). `size` is optional and holds fixed sizes of things, like touch targets: its names can't repeat a spacing name or start with `icon`, because on the web they all share Tailwind's spacing scale. A radius of 9999 or more is fully rounded on the web. Icon sizes are the sizes icons are drawn at in content.

**Typography** entries need:

| Field | Rule |
|---|---|
| `size`, `lineHeight` | Positive numbers (points on iOS, sp on Android, converted to rem on web) |
| `weight` | 100, 200, ... 900. With a shared font, every weight used here needs a file under `font.files`. |
| `ios` | The Dynamic Type style it scales with: `largeTitle`, `title`, `title2`, `title3`, `headline`, `subheadline`, `body`, `callout`, `footnote`, `caption`, `caption2` |
| `android` | Optional. The Material 3 type style it fills, so stock Material components use it (leave it out for a style only your own screens use, or it changes those components on Android only): `displayLarge` to `displaySmall`, `headlineLarge` to `headlineSmall`, `titleLarge` to `titleSmall`, `bodyLarge` to `bodySmall`, `labelLarge` to `labelSmall` |

A `body` style is required. Every platform uses `size`; `lineHeight` applies on Android and web. On iOS the style scales relative to its Dynamic Type style, so text follows the user's text size setting.

**Motion** is optional. Names must be unique across its three groups.

| Group | Rule |
|---|---|
| `duration` | Positive numbers of milliseconds |
| `easing` | Four cubic-bezier numbers `[x1, y1, x2, y2]`, with x values from 0 to 1 |
| `spring` | `duration` in milliseconds and `bounce` from 0 up to (not including) 1, as SwiftUI defines them. Android gets the same spring as a damping ratio of `1 - bounce` and a stiffness of `(2π / duration)²`. The web gets a CSS `linear()` curve sampled from it, with the time the spring takes to settle as its duration. |

**Elevation** is optional: one shadow per name, with `y` (offset), `blur`, `opacity` (0 to 1) and an optional `color` naming a color token (black if left out). A tinted shadow follows dark mode.

**Font** is the typeface all three apps share:

| Field | Rule |
|---|---|
| `family` | The font's family name as the files carry it (`"Inter"`), or `"system"` for each platform's own font |
| `files` | A map from weight to a `.ttf` or `.otf` file in `contracts/fonts/`. Each file must really be that family and weight, and every weight the typography uses must be present. Not allowed with `"system"`. |
| `web` | Optional: a map from weight to a `.woff2` (or `.woff`) file to serve on the web instead of the mobile file |

`make font FAMILY="Open Sans"` downloads a Google Fonts family and fills this in; see the [CLI reference](/docs/reference/cli/#font). With `"system"`, each style's `size` must equal its iOS style's default size (`body` is 17, `subheadline` 15, `title3` 20, and so on), because iOS then takes the size from Dynamic Type.

### Generated

| Token | iOS | Android | Web |
|---|---|---|---|
| Colors | `AppColors.primary` (adapts to dark mode) and the global accent color | `AppTheme.colors.primary`, mapped onto Material 3 roles; `@color/token_primary` resources with night variants | `--color-primary` in a Tailwind `@theme`: `bg-primary`, `text-on-primary` |
| Spacing | `AppSpacing.md` | `AppSpacing.md` | `--spacing-md`: `p-md`, `gap-md`. Width utilities named like Tailwind's container sizes (`w-md`, `max-w-md`, `min-w-sm`) keep the container size, so `max-w-md` is 28rem, not 12px. For a spacing-sized width, write `w-(--spacing-md)`. |
| Radius | `AppRadius.lg` | `AppRadius.lg`, and Material 3 shapes | `--radius-lg`: `rounded-lg` |
| Icon sizes | `AppIconSize.md` | `AppIconSize.md` | `--spacing-icon-md`: `size-icon-md` |
| Sizes | `AppSize.touchTarget` | `AppSize.touchTarget` | `--spacing-touch-target`: `size-touch-target`, `min-h-touch-target` |
| Type | `AppTypography.title`, as `Font.custom("Inter-SemiBold", size: 20, relativeTo: .title3)` | `AppTypography.title`, with `fontFamily = AppFontFamily`, and Material 3 typography | `--text-title`: `text-title` |
| Text sizes (numbers) | `AppTextSize.title` (`CGFloat`) | `AppTextSize.title` (sp) | `AppTextSize.title` in `src/generated/tokens.ts`, which also has `AppSpacing`, `AppRadius`, `AppIconSize` and `AppSize` as numbers |
| Motion | `AppMotion.fast` (seconds), `AppMotion.standard(_:)` and `AppMotion.snappy` (`Animation`), and `AppMotion.reduced(_:_:)` for Reduce Motion | `AppMotion.fast` (ms), `AppMotion.standard<T>()` (`tween`), `AppMotion.standardEasing` and `AppMotion.snappy<T>()` (`spring`) | `--transition-duration-fast`, `--ease-standard`, `--ease-snappy`: `duration-fast`, `ease-standard`, `ease-snappy duration-snappy` |
| Elevation | `.shadow(AppElevation.low)` | `Modifier.shadow(AppElevation.low, shape)` (in the template's `AppTheme.kt`) | `--shadow-low`: `shadow-low` |
| Font | The files in `App/Generated/Fonts/`, registered at launch by `AppFonts.register()` (called from `AppMain`) | The files as `res/font/generated_*` resources behind `AppFontFamily`, including unmapped Material 3 type slots | The files in `src/generated/fonts/`, with one `@font-face` per weight and `--font-sans` set to the family |

With `"family": "system"`, `AppTypography.title` is `.title3.weight(.semibold)` on iOS, Android styles have no `fontFamily`, and `--font-sans` is the system stack.

On Android, screens and app bars sit on `background` (as on iOS) and `surface` is used for cards. A color named after another Material 3 role (like `secondary`) replaces that role's default. On the web, the theme also defines shadcn/ui's variable names (`foreground`, `card`, `muted`, `border`, ...) mapped onto the tokens, so shadcn/ui components pick up the design. Dark values apply when `<html>` has the `dark` class.

## strings/

One JSON file per locale: `contracts/strings/en.json`, `contracts/strings/fr.json`, and so on. The default locale's file (from `app.json`) is the source; other files translate its keys.

```json
{
  "settings.title": "Settings",
  "settings.about.version": "Version {version} ({build:int})",
  "notes.count": { "one": "{count} note", "other": "{count} notes" }
}
```

| Rule | Detail |
|---|---|
| Keys | Dot-separated camelCase words: `settings.appearance.title`. Two keys can't map to the same name. `app.name` isn't allowed (the name comes from `app.json`). |
| Placeholders | `{name}` is a string, `{name:int}` an integer. |
| Plurals | An object with `zero`, `one`, `two`, `few`, `many` and `other` forms. `other` is required, and the only placeholder allowed is `{count}`. A `zero` form is used for a count of 0 in every language on every platform, even where the language's plural rules have no zero category (English): iOS does this itself, and the generated web and Android code (`AppPlurals`) do it too. |
| Translations | Must use the same placeholders and plural shape as the source, and can't add keys the source doesn't have. Missing keys fall back to the source. |

### Generated

| Key | iOS | Android | Web |
|---|---|---|---|
| `settings.title` | `Strings.settingsTitle` | `stringResource(R.string.settings_title)` | `strings.settingsTitle` |
| `settings.about.version` | `Strings.settingsAboutVersion(version:build:)` | `stringResource(R.string.settings_about_version, version, build)` | `strings.settingsAboutVersion({ version, build })` |
| `notes.count` | `Strings.notesCount(count:)` | `AppPlurals.notesCount(count)` (or `AppPlurals.notesCount(resources, count)` outside composables) | `strings.notesCount(count)` |

Files: `App/Generated/Localizable.xcstrings` and `Strings.swift` on iOS; `res/values/generated_strings.xml` (plus `values-fr`, `values-pt-rBR`, `values-b+zh+Hans` and so on) on Android, which also gets `app_name`; `src/generated/strings.ts` on web, with `setLocale()`.

## icons.json

Every icon is drawn from the same shape data on all three platforms, so it looks the same everywhere.

```json
{
  "$family": "lucide",
  "settings": "settings",
  "back": { "icon": "arrow-left", "mirrored": true },
  "logo": { "svg": "logo.svg" }
}
```

| Field | Value |
|---|---|
| `$family` | The icon family names come from. Optional; `lucide` is the only one geeknative ships, with all of [Lucide's](https://lucide.dev/icons) icons built in. |
| `$strokeWidth` | Optional stroke width for the whole set, in Lucide's 24-unit grid (default 2) |
| A name: `"settings"` | A Lucide icon name. A name that isn't in the catalog fails `make gen`. |
| `{ "icon": "arrow-left", "mirrored": true }` | The same, flipped in right-to-left layouts |
| `{ "svg": "logo.svg" }` | Your own single-color SVG in `contracts/icons/`: a square `viewBox`, built from `path`, `circle`, `ellipse`, `rect`, `line`, `polyline` and `polygon`, without transforms, gradients, masks or text |

Icons take the current text color. In code: `Image(AppIcon.settings)` on iOS, `Icon(AppIcons.settings, contentDescription = ...)` on Android, and `<AppIcons.settings className="size-icon-md" />` on web.

### Generated

| Platform | Files |
|---|---|
| iOS | `App/Generated/Icons.xcassets`, one template image set per icon (vector data kept, so it scales); `Icons.swift` with an `ImageResource` per icon |
| Android | `res/drawable/generated_icon_<name>.xml` vector drawables (`autoMirrored` when mirrored); `Icons.kt` with an `ImageVector` per icon |
| Web | `src/generated/icons.tsx`: one inline SVG component per icon, with no icon library dependency |

## .env

Public settings and secrets live in one file at the project root. `make gen` compiles them into each app, and the build picks one environment.

```text
GEEKNATIVE_PUBLIC_API_BASE_URL__development=http://localhost:8080
GEEKNATIVE_PUBLIC_API_BASE_URL__staging=https://staging.example.com
GEEKNATIVE_PUBLIC_API_BASE_URL__production=https://api.example.com
GEEKNATIVE_PUBLIC_BETA_FEATURES__development=true
GEEKNATIVE_PUBLIC_BETA_FEATURES__staging=true
GEEKNATIVE_PUBLIC_BETA_FEATURES__production=false
MAPS_API_KEY=secret-value
```

A key that starts with `GEEKNATIVE_PUBLIC_` is public. The name and the environment are split on `__`: `API_BASE_URL` becomes `AppConfig.apiBaseUrl`, and `development` is the environment. `development`, `staging`, and `production` always exist. Another suffix, such as `__qa`, joins that list, and then every public name needs it. A public name missing an environment is an error.

The type is inferred. Values that are all `true` or `false` become booleans. Values that are all whole numbers become ints. Values that are all absolute URLs become URLs. Anything else is a string. Mixed types are an error.

Any other `SCREAMING_SNAKE` key is a secret. There is one value, not one per environment. `MAPS_API_KEY` becomes `AppSecrets.mapsApiKey`. A `GEEKNATIVE_*` key that is not public is rejected. `GEEKNATIVE_ENV` stays a shell or `make ENV=` switch.

`.env` is git-ignored. `make gen` writes `.env.example` with every key and a blank value, and that file is committed. Copy it to `.env` and fill in the values. `.env` overrides `.env.example`. A fresh clone still generates, and `make gen` warns while a public or secret value is empty. If you already have a filled `.env.example`, copy it to `.env` before the next `make gen`, because that run rewrites the example with blank values. The starter has no keys, because it has no backend yet.

### Generated

| Value | iOS | Android | Web |
|---|---|---|---|
| Current environment | `AppEnvironment.current` | `AppEnvironment.current` | `environment` |
| `apiBaseUrl` | `AppConfig.apiBaseUrl` (a `URL`) | `AppConfig.apiBaseUrl` | `AppConfig.apiBaseUrl` |

Types map to `URL`, `String`, `Bool` and `Int` on iOS, `String`, `Boolean` and `Int` on Android, and `string`, `boolean` and `number` on the web.

### Choosing the environment

Debug builds use `development` and release builds use `production`. To build another environment:

| Platform | How |
|---|---|
| iOS | `APP_ENVIRONMENT` in `Config/Debug.xcconfig` and `Config/Release.xcconfig`. Override with `xcodebuild APP_ENVIRONMENT=staging`. |
| Android | `./gradlew -PappEnvironment=staging`. The value becomes `BuildConfig.APP_ENVIRONMENT`. |
| Web | The `VITE_APP_ENVIRONMENT` environment variable. Without it, the dev server uses `development` and a build uses `production`. |

An unknown environment name fails when the app starts, with a message listing the valid names.

### Secrets

Secret keys are every `.env` key that does not start with `GEEKNATIVE_PUBLIC_`. The value never goes in a committed file.

`make gen` reads the merged env and generates:

| Platform | Generated | Committed |
|---|---|---|
| iOS | `AppSecrets.mapsApiKey`, with the value written into `App/Generated/AppSecrets.swift` | No, it is git-ignored |
| Android | `AppSecrets.mapsApiKey`, with the value written into `generated/AppSecrets.kt` | No, it is git-ignored |
| Web | `AppSecrets.mapsApiKey` from `src/generated/secrets.server.ts`, which reads `process.env.MAPS_API_KEY` on the server | Yes, it holds names only |

The web module throws if it runs in the browser. Use it only in server functions and API routes.

If a public or secret value is missing or empty, the generated value is empty and `make gen` prints a warning, so a fresh clone still builds. `make doctor` reports the same thing. Copy `.env.example` to `.env` and fill in the lines.

Mobile apps embed the values they are built with, so treat the built app as readable by anyone who has it. Keep keys that must stay private on a server.

## HTTP (`core/crates/services/src/api`)

HTTP calls are Rust, not a contract. Drop an OpenAPI 3.1 document and run `geeknative import-api openapi.json` (or `make import-api SPEC=openapi.json`). That writes `core/crates/services/src/api/endpoints/<segment>.rs`: one module per first path segment, shared schemas in `dto/common.rs`, other schemas in `dto/<segment>.rs`, and a `pub async fn` per operation that calls `crate::api::client`. It also adds `pub use services::api;` to `core/crates/app/src/lib.rs`. The JSON is only the input. After the import, the Rust is the source, and `make gen` exports it (`get_story` becomes `getStory`). Put the server address in `.env` as `GEEKNATIVE_PUBLIC_API_BASE_URL__<environment>`, one absolute URL per environment. Local repositories stay the live backend until a repository calls the exported function. Android already has `android.permission.INTERNET`.

With no path, `import-api` reads `openapi.json` or `contracts/openapi.json`. A directory of task files (`paths` and `components.schemas` only, one file per task) imports the same way. There is no `contracts/api/` for `make gen` to read. A project that still has files generated from that folder should run `make gen`: those files are removed. Run `import-api` again to replace the Rust modules.

`crate::http` owns the URL encoding, the bearer token, and the status check. Generated endpoints call it through `crate::api::client`. A function takes `get`, `post`, `put`, `patch`, or `delete`, fills `{name}` with `path_param`, adds `query` or `query_opt`, and finishes with `send_json` or `send_empty`. Arguments and fields that cross the bridge are `bool`, `i32`, `i64`, `f64`, `String`, `&str`, `Option`, `Vec`, or a `pub` struct or enum re-exported from the app crate. Return `Result<T, crate::SdkError>`. `T` may be `()` when the call finishes with `send_empty`.

```rust
pub async fn get_item(id: String) -> Result<Item, crate::sdk::SdkError> {
    crate::sdk::http::get("/items/{id}")
        .path_param("id", &id)
        .send_json()
        .await
}
```

## All generated files

| Platform | Files |
|---|---|
| iOS | `apps/ios/App/Generated/`: `AppIdentity.swift`, `GeneratedInfo.plist` (with a scheme, `ios.infoPlist`, or `userInterfaceStyle`), `App.entitlements` (with `ios.entitlements`), `LaunchImage.xcassets` (with `splash.image`), `AppConfig.swift`, `AppSecrets.swift` (only with secrets), `Tokens.swift`, `Strings.swift`, `Icons.swift`, `Localizable.xcstrings`, `Colors.xcassets` (accent color), `Icons.xcassets`, `Fonts/`; `apps/ios/Config/Identity.xcconfig` and `AppInfo.xcconfig` |
| Project root | `.env.example` (only when `.env` has public values or secrets) |
| Android | `apps/android/app/src/main/kotlin/app/generated/`: `AppIdentity.kt`, `AppConfig.kt`, `AppSecrets.kt` (only with secrets), `Tokens.kt`, `Icons.kt`; `res/values/generated_colors.xml`, `res/values-night/generated_colors.xml`, `res/values*/generated_strings.xml`, `res/drawable/generated_icon_*.xml`, `res/drawable/generated_splash.png` (with `splash.image`), `res/font/generated_*`; `src/debug/AndroidManifest.xml` and `src/release/AndroidManifest.xml` (with permissions, blocked permissions, a scheme, or intent filters); `apps/android/app/identity.properties` |
| Web | `apps/web/src/generated/`: `app.ts`, `config.ts`, `secrets.server.ts` (only with secrets), `tokens.css`, `strings.ts`, `icons.tsx`, `fonts/`; `public/manifest.webmanifest` when a PWA field is set |
## Validation errors

Problems are reported with the file and field, so an agent can fix them directly:

```text
✖ contracts/tokens.json color.primary.light must be a hex color like "#4F46E5" or "#4F46E5CC" (got "#4F46E").
✖ contracts/strings/fr.json "settings.about.version" must use the same placeholders and plural shape as en.json.
✖ .env key GEEKNATIVE_PUBLIC_API_BASE_URL is missing a value for "staging". Every public value needs every environment.
✖ .env key GEEKNATIVE_PUBLIC_API_BASE_URL has mixed types across environments. Use the same kind of value for each one: string, absolute URL, true/false, or a whole number.
✖ contracts/config.json is no longer read. Move public values to .env as GEEKNATIVE_PUBLIC_<NAME>__<environment> and secrets as SCREAMING_SNAKE keys, then delete contracts/config.json.
✖ contracts/icons.json "star" "sparkly-star" is not a Lucide icon. Browse https://lucide.dev/icons for names like "settings" or "arrow-left".
✖ contracts/fonts/Inter-Regular.ttf has weight 400, but font.files lists it under "500".
✖ contracts/tokens.json font "Inter" has no file for weight 600, which typography uses. Add "600" to font.files. Run `make font FAMILY="Inter"` to download the files and fill this in.
```
