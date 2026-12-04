export const geekNativeLocationVersion = "0.1.0";
export class LocationException extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = "LocationException";
        this.code = code;
    }
}
const terminal = new Set([
    "permission_denied",
    "permission_restricted",
    "location_services_disabled",
    "provider_unavailable",
    "sdk_disposed",
    "request_cancelled",
]);
function positionOptions(action) {
    const high = action.accuracy === "high";
    return { enableHighAccuracy: high, timeout: action.timeoutMs || 15000, maximumAge: 0 };
}
function fromPosition(position) {
    const coords = position.coords;
    const location = {
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        timestamp: position.timestamp,
        source: "geolocation",
    };
    if (coords.altitude != null)
        location.altitude = coords.altitude;
    if (coords.altitudeAccuracy != null)
        location.altitudeAccuracy = coords.altitudeAccuracy;
    if (coords.speed != null && coords.speed >= 0)
        location.speed = coords.speed;
    if (coords.heading != null && coords.heading >= 0)
        location.heading = coords.heading;
    return location;
}
function browserCode(error) {
    if (error.code === 1)
        return "permission_denied";
    if (error.code === 3)
        return "timeout";
    return "location_unavailable";
}
/** Foreground location. Pass a Rust engine from `loadWasmEngine`, or a test double. */
export class GeekNativeLocation {
    disposed = false;
    depth = 0;
    watchId = null;
    cached = null;
    recentFix = null;
    recentFixAt = 0;
    listener = null;
    engine;
    geolocation;
    constructor(engine, geolocation) {
        this.engine = engine;
        this.geolocation = geolocation === undefined
            ? (typeof navigator !== "undefined" ? navigator.geolocation : null)
            : geolocation;
        this.cycle(JSON.stringify({ protocol: 1, kind: "initialize" }));
    }
    available() {
        if (!this.geolocation)
            return false;
        if (typeof window === "undefined")
            return true;
        return window.isSecureContext;
    }
    async getCurrentPosition(options = {}) {
        this.ensure();
        if (!this.available())
            throw new LocationException("provider_unavailable", "geolocation is unavailable outside a secure context");
        const requestId = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const done = (event) => {
                if (event.requestId !== requestId)
                    return false;
                if (event.kind === "location" && event.location) {
                    resolve(event.location);
                    return true;
                }
                if (event.kind === "error") {
                    reject(new LocationException(event.code || "internal", event.message || "location failed"));
                    return true;
                }
                return false;
            };
            this.pending.set(requestId, done);
            this.cycle(JSON.stringify({
                protocol: 1,
                kind: "get_current_location",
                requestId,
                options: { accuracy: options.accuracy ?? "balanced", timeoutMs: options.timeoutMs ?? 15000, maximumAgeMs: options.maximumAgeMs ?? 0 },
            }));
        });
    }
    watchPosition(options, listener) {
        this.ensure();
        if (this.listener)
            throw new LocationException("invalid_configuration", "a tracking subscription is already active");
        const sessionId = crypto.randomUUID();
        this.listener = listener;
        this.cycle(JSON.stringify({
            protocol: 1,
            kind: "start_tracking",
            sessionId,
            options: { accuracy: options.accuracy ?? "balanced", distanceInterval: options.distanceInterval ?? 0, timeoutMs: 0 },
        }));
        return { remove: () => this.stop(sessionId) };
    }
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.stopWatch();
        this.listener = null;
        this.cached = null;
        this.recentFix = null;
        this.recentFixAt = 0;
        this.cycle(JSON.stringify({ protocol: 1, kind: "reset" }));
    }
    pending = new Map();
    remember(location) {
        this.recentFix = location;
        this.recentFixAt = Date.now();
    }
    freshFix() {
        if (!this.recentFix || Date.now() - this.recentFixAt > 120_000)
            return null;
        return this.recentFix;
    }
    stop(sessionId) {
        this.listener = null;
        this.stopWatch();
        this.cycle(JSON.stringify({ protocol: 1, kind: "stop_tracking", sessionId }));
    }
    stopWatch() {
        if (this.watchId != null && this.geolocation)
            this.geolocation.clearWatch(this.watchId);
        this.watchId = null;
    }
    ensure() {
        if (this.disposed)
            throw new LocationException("sdk_disposed", "SDK disposed");
    }
    cycle(input) {
        if (this.depth >= 8)
            return;
        this.depth += 1;
        try {
            const actions = JSON.parse(this.engine.handle(input));
            const events = JSON.parse(this.engine.takeEvents());
            this.dispatch(events);
            this.execute(actions);
        }
        finally {
            this.depth -= 1;
        }
    }
    execute(actions) {
        const geo = this.geolocation;
        for (const action of actions) {
            if (action.op === "requestPermission") {
                if (!geo || !this.available()) {
                    this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "denied", canAskAgain: false, precise: false }));
                    continue;
                }
                geo.getCurrentPosition((position) => {
                    this.cached = fromPosition(position);
                    this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "granted", canAskAgain: true, precise: action.accuracy === "high" }));
                }, (error) => this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: browserCode(error) === "permission_denied" ? "denied" : "denied", canAskAgain: true, precise: false })), positionOptions(action));
            }
            else if (action.op === "getCurrentLocation") {
                const remembered = this.cached ?? this.freshFix();
                this.cached = null;
                if (remembered) {
                    this.remember(remembered);
                    this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, location: remembered }));
                    continue;
                }
                if (!geo || !this.available()) {
                    this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, code: "provider_unavailable", message: "geolocation is unavailable" }));
                    continue;
                }
                geo.getCurrentPosition((position) => {
                    const location = fromPosition(position);
                    this.remember(location);
                    this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, location }));
                }, (error) => this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, code: browserCode(error), message: error.message })), positionOptions(action));
            }
            else if (action.op === "startLocationUpdates") {
                if (!geo || !this.available())
                    return;
                this.stopWatch();
                this.watchId = geo.watchPosition((position) => this.cycle(JSON.stringify({ protocol: 1, kind: "location_received", sessionId: action.sessionId, generation: action.generation ?? 0, location: fromPosition(position) })), (error) => this.cycle(JSON.stringify({ protocol: 1, kind: "location_failed", sessionId: action.sessionId, generation: action.generation ?? 0, code: browserCode(error), message: error.message })), positionOptions(action));
            }
            else if (action.op === "stopLocationUpdates") {
                this.stopWatch();
            }
        }
    }
    dispatch(events) {
        for (const event of events) {
            if (event.requestId && this.pending.get(event.requestId)?.(event))
                this.pending.delete(event.requestId);
            if (event.kind === "location" && !event.requestId && event.location)
                this.listener?.({ ok: true, location: event.location });
            if (event.kind === "error" && !event.requestId) {
                const error = new LocationException(event.code || "internal", event.message || "location failed");
                this.listener?.({ ok: false, error });
                if (terminal.has(error.code))
                    this.listener = null;
            }
        }
    }
}
export async function loadWasmEngine() {
    const wasm = await import("./generated/geeknative_location.js");
    const init = wasm.default;
    if (typeof init === "function")
        await init();
    return {
        handle: (input) => wasm.locationHandle(input),
        takeEvents: () => wasm.locationTakeEvents(),
        reset: () => wasm.locationReset(),
    };
}
