# Architecture

`geeknative-location` uses GeekNative's **Single Rust Binary + Pre-Built Native Plugin** architecture:

1. **Rust SDK crate (`core/`, `geeknative-location`):**
   - Pure Rust crate depending only on `geeknative-sdk-core`, `serde`, and `serde_json`.
   - Linked directly into an app's `logic` crate when `"sdks": ["location"]` is declared in `contracts/app.json`.
   - Validates `LocationOptions` before invoking the host and validates returned `GeoLocation` fixes (finite coordinates, `[-90, 90]` / `[-180, 180]` bounds, non-negative accuracy, non-zero timestamp).
2. **Host Plugin Bridge (`geeknative-sdk-core` + `LogicSdk`):**
   - Crosses the single app-level UniFFI / `wasm-bindgen` boundary via `(sdk, method, payloadJson) -> envelopeJson` (`{"ok":true,"data":...}` or `{"ok":false,"code":...,"message":...}`).
   - Because the plugin signature uses plain string closures (`(method, payloadJson) -> String`), pre-built native packages (`AAR`, Swift package, npm module) never depend on app-generated UniFFI or WASM types.
3. **Pre-Built Native Platform Packages (`web/`, `ios/`, `android/`):**
   - **Web:** wraps `navigator.geolocation` and `navigator.permissions` in secure contexts.
   - **iOS:** wraps `CLLocationManager` on `@MainActor` (When In Use foreground authorization).
   - **Android:** wraps `LocationManager` + `ActivityResultContracts.RequestMultiplePermissions` with zero Google Play Services or JNA dependencies in the library AAR.
