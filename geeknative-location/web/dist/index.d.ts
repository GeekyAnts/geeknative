export declare const geekNativeLocationVersion = "0.1.0";
export interface GeoLocation {
    latitude: number;
    longitude: number;
    accuracy: number;
    altitude?: number;
    altitudeAccuracy?: number;
    speed?: number;
    heading?: number;
    timestamp: number;
    source?: string;
}
export interface LocationOptions {
    accuracy?: "high" | "balanced" | "low" | "lowest";
    timeoutMs?: number;
    maximumAgeMs?: number;
    distanceInterval?: number;
}
export type LocationErrorCode = "permission_denied" | "permission_restricted" | "location_services_disabled" | "provider_unavailable" | "timeout" | "location_unavailable" | "invalid_configuration" | "invalid_location" | "request_cancelled" | "sdk_disposed" | "internal";
export declare class LocationException extends Error {
    readonly code: LocationErrorCode;
    constructor(code: LocationErrorCode, message: string);
}
export interface LocationEngine {
    handle(input: string): string;
    takeEvents(): string;
    reset(): string;
    free?(): void;
}
export interface BrowserGeolocation {
    getCurrentPosition(success: (position: GeolocationPosition) => void, error?: (error: GeolocationPositionError) => void, options?: PositionOptions): void;
    watchPosition(success: (position: GeolocationPosition) => void, error?: (error: GeolocationPositionError) => void, options?: PositionOptions): number;
    clearWatch(id: number): void;
}
/** Foreground location. Pass a Rust engine from `loadWasmEngine`, or a test double. */
export declare class GeekNativeLocation {
    private disposed;
    private depth;
    private watchId;
    private cached;
    private readonly onVisibility;
    private listener;
    private readonly engine;
    private readonly geolocation;
    constructor(engine: LocationEngine, geolocation?: BrowserGeolocation | null);
    available(): boolean;
    getCurrentPosition(options?: LocationOptions): Promise<GeoLocation>;
    watchPosition(options: LocationOptions, listener: GeekNativeLocation["listener"]): {
        remove: () => void;
    };
    dispose(): void;
    private pending;
    private syncFacts;
    private deviceFacts;
    private stop;
    private stopWatch;
    private ensure;
    private cycle;
    private execute;
    private reportProvider;
    private finishCurrent;
    private failPermission;
    private failCurrent;
    private failWatch;
    private dispatch;
}
export declare function loadWasmEngine(): Promise<LocationEngine>;
