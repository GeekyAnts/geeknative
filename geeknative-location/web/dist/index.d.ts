export declare const geekNativeLocationVersion = "0.1.0";
export declare const LOCATION_SDK_ID = "location";
export type LocationAccuracy = "high" | "balanced" | "low" | "lowest";
export type PermissionStatus = "granted" | "denied" | "restricted" | "unknown";
export interface LocationPermission {
    status: PermissionStatus;
    granted: boolean;
    precise: boolean;
    canAskAgain: boolean;
}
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
    accuracy?: LocationAccuracy;
    timeoutMs?: number;
    maximumAgeMs?: number;
    distanceInterval?: number;
}
export type LocationErrorCode = "not_installed" | "permission_denied" | "permission_restricted" | "location_services_disabled" | "provider_unavailable" | "timeout" | "location_unavailable" | "invalid_configuration" | "invalid_location" | "request_cancelled" | "internal";
export declare class LocationException extends Error {
    readonly code: LocationErrorCode;
    readonly detail?: string;
    constructor(code: LocationErrorCode, message: string, detail?: string);
}
export interface BrowserGeolocation {
    getCurrentPosition(success: (position: GeolocationPosition) => void, error?: (error: GeolocationPositionError) => void, options?: PositionOptions): void;
    watchPosition?(success: (position: GeolocationPosition) => void, error?: (error: GeolocationPositionError) => void, options?: PositionOptions): number;
    clearWatch?(id: number): void;
}
export interface BrowserPermissions {
    query(descriptor: {
        name: "geolocation";
    }): Promise<{
        state: "granted" | "denied" | "prompt";
    }>;
}
export interface LocationPluginOptions {
    geolocation?: BrowserGeolocation | null;
    permissions?: BrowserPermissions | null;
    secureContext?: boolean;
}
export type WebLocationPluginHandler = (method: string, payloadJson: string) => Promise<string>;
/**
 * Native browser implementation of the `geeknative-location` platform contract.
 * Can be called directly from TypeScript or wired into Rust `logic` via `createLocationPlugin`.
 */
export declare class GeekNativeLocation {
    private readonly geolocation;
    private readonly permissions;
    private readonly secureOverride;
    private lastKnown;
    private promptCache;
    constructor(options?: LocationPluginOptions);
    available(): boolean;
    getPermission(): Promise<LocationPermission>;
    requestPermission(precise?: boolean): Promise<LocationPermission>;
    getCurrentPosition(options?: LocationOptions): Promise<GeoLocation>;
    getLastKnownPosition(): Promise<GeoLocation | null>;
    invokePlugin(method: string, payloadJson: string): Promise<string>;
}
/**
 * Creates a host plugin handler for `registerLogicPlugin("location", createLocationPlugin())`.
 */
export declare function createLocationPlugin(options?: LocationPluginOptions): WebLocationPluginHandler;
