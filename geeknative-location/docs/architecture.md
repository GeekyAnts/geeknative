# Architecture

`GeekNativeLocation` on each platform creates a request id and sends JSON into `geeknative_location`. The engine returns actions such as `requestPermission`, `getCurrentLocation`, and `startLocationUpdates`. The platform runs the action with LocationManager, Core Location, or `navigator.geolocation`, then sends the result back and drains events.

Rust does not keep a thread or a timer. Timeouts are armed by the host.

Latitude and longitude are required. Altitude, speed, and heading are omitted when the platform does not have them. A zero timestamp is rejected.

Android and iOS ask for foreground permission. The web API only works in a secure context. None of the three track in the background.
