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
    const high = action.accuracy === "high" || action.precise === true;
    return { enableHighAccuracy: high, timeout: action.timeoutMs || 15000, maximumAge: action.maximumAgeMs ?? 0 };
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
/** Foreground location. Pass a Rust engine from `loadWasmEngine`, or a test double. */
export class GeekNativeLocation {
    disposed = false;
    depth = 0;
    watchId = null;
    cached = null;
    onVisibility = () => {
        const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
        this.cycle(JSON.stringify({ protocol: 1, kind: hidden ? "background" : "foreground" }));
    };
    listener = null;
    engine;
    geolocation;
    constructor(engine, geolocation) {
        this.engine = engine;
        this.geolocation = geolocation === undefined
            ? (typeof navigator !== "undefined" ? navigator.geolocation : null)
            : geolocation;
        this.cycle(JSON.stringify({ protocol: 1, kind: "initialize" }));
        if (typeof document !== "undefined")
            document.addEventListener("visibilitychange", this.onVisibility);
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
        const requestId = crypto.randomUUID();
        const facts = await this.deviceFacts();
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
                ...facts,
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
            ...this.syncFacts(),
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
        if (typeof document !== "undefined")
            document.removeEventListener("visibilitychange", this.onVisibility);
        this.cycle(JSON.stringify({ protocol: 1, kind: "reset" }));
        this.engine.free?.();
    }
    pending = new Map();
    syncFacts() {
        return { provider: this.available() ? "available" : "unavailable" };
    }
    async deviceFacts() {
        let permission = { status: "unknown", canAskAgain: true, precise: false };
        const permissions = typeof navigator !== "undefined" ? navigator.permissions : undefined;
        if (permissions?.query) {
            try {
                const status = await permissions.query({ name: "geolocation" });
                if (status.state === "granted")
                    permission = { status: "granted", canAskAgain: true, precise: true };
                else if (status.state === "denied")
                    permission = { status: "denied", canAskAgain: false, precise: false };
            }
            catch {
                permission = { status: "unknown", canAskAgain: true, precise: false };
            }
        }
        return { ...this.syncFacts(), permission };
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
                    this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "granted", canAskAgain: true, precise: action.precise === true }));
                }, (error) => this.failPermission(action, error), positionOptions(action));
            }
            else if (action.op === "getCurrentLocation") {
                if (this.cached) {
                    const location = this.cached;
                    this.cached = null;
                    this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, location }));
                    continue;
                }
                if (!geo || !this.available()) {
                    this.reportProvider("unavailable");
                    this.finishCurrent(action, "provider_unavailable", "geolocation is unavailable");
                    continue;
                }
                geo.getCurrentPosition((position) => {
                    this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, location: fromPosition(position) }));
                }, (error) => this.failCurrent(action, error), positionOptions(action));
            }
            else if (action.op === "startLocationUpdates") {
                if (!geo || !this.available())
                    return;
                this.stopWatch();
                this.watchId = geo.watchPosition((position) => this.cycle(JSON.stringify({ protocol: 1, kind: "location_received", sessionId: action.sessionId, generation: action.generation ?? 0, location: fromPosition(position) })), (error) => this.failWatch(action, error), positionOptions(action));
            }
            else if (action.op === "stopLocationUpdates") {
                this.stopWatch();
            }
        }
    }
    reportProvider(status) {
        this.cycle(JSON.stringify({ protocol: 1, kind: "provider_status_changed", status, nowMs: Date.now() }));
    }
    finishCurrent(action, code, message) {
        this.cycle(JSON.stringify({ protocol: 1, kind: "current_location_result", requestId: action.requestId, generation: action.generation ?? 0, code, message, nowMs: Date.now() }));
    }
    failPermission(action, error) {
        if (error.code === 1) {
            this.cycle(JSON.stringify({ protocol: 1, kind: "permission_changed", requestId: action.requestId, status: "denied", canAskAgain: true, precise: false, nowMs: Date.now() }));
            return;
        }
        if (error.code === 2)
            this.reportProvider("unavailable");
        this.finishCurrent(action, error.code === 3 ? "timeout" : "location_unavailable", error.message);
    }
    failCurrent(action, error) {
        if (error.code === 2)
            this.reportProvider("unavailable");
        const code = error.code === 1 ? "permission_denied" : error.code === 3 ? "timeout" : "location_unavailable";
        this.finishCurrent(action, code, error.message);
    }
    failWatch(action, error) {
        if (error.code === 2)
            this.reportProvider("unavailable");
        const code = error.code === 1 ? "permission_denied" : error.code === 3 ? "timeout" : "location_unavailable";
        this.cycle(JSON.stringify({ protocol: 1, kind: "location_failed", sessionId: action.sessionId, generation: action.generation ?? 0, code, message: error.message, nowMs: Date.now() }));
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
    const ptr = wasm.locationNew();
    return {
        handle: (input) => wasm.locationHandle(ptr, input),
        takeEvents: () => wasm.locationTakeEvents(ptr),
        reset: () => wasm.locationHandle(ptr, JSON.stringify({ protocol: 1, kind: "reset" })),
        free: () => wasm.locationFree(ptr),
    };
}
