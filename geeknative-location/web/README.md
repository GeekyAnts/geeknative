# geeknative-location for the web

Version 0.1.0. The package uses `navigator.geolocation` in a secure context (`https` or `localhost`). The Rust engine is loaded with `loadWasmEngine()` after `geeknative-location/scripts/build-native.sh wasm`.

```ts
import { GeekNativeLocation, loadWasmEngine } from "geeknative-location"

const location = new GeekNativeLocation(await loadWasmEngine())
if (location.available()) {
  const fix = await location.getCurrentPosition({ accuracy: "high", timeoutMs: 10000 })
  console.log(fix.latitude, fix.longitude)
}
```

Browsers do not support background location. A denied permission, a timeout, and a missing secure context are separate errors. Missing altitude, speed, and heading stay absent.

Install from this folder after `npm run build`:

```json
{ "dependencies": { "geeknative-location": "file:../../web" } }
```
