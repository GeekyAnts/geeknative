# geeknative-location for the web

Pure TypeScript/ESM browser plugin (`geeknative-location`, 0.1.0) wrapping `navigator.geolocation` and `navigator.permissions` in secure contexts (`https` or `localhost`). Contains zero second WASM binaries — Rust logic links `geeknative-location` directly into your app's `logic` WASM module.

## Build & test

```sh
npm run build && npm test
```

## Wire into a Web app

```ts
import { createLocationPlugin, LOCATION_SDK_ID } from 'geeknative-location'
import { configureLiveLogicSdk, registerLogicPlugin } from '#/core/LogicSdk'

registerLogicPlugin(LOCATION_SDK_ID, createLocationPlugin())
configureLiveLogicSdk()
```
