# geeknative-location changelog

## 0.1.0

Foreground location on Android (`LocationManager`) and iOS (Core Location).

- Request and read When In Use / foreground permission.
- Current position, last known position, and one continuous foreground subscription.
- Shared Rust engine for permission state, request ids, sessions, validation, and a bounded event queue.
- No background tracking and no fused location provider.
