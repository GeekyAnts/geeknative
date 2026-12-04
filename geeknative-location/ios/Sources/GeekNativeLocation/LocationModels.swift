import Foundation

/// geeknative-location 0.1.0. Foreground location only.
public let geekNativeLocationVersion = "0.1.0"

public enum LocationAccuracy: String, Sendable {
    case high, balanced, low, lowest
}

public enum LocationErrorCode: String, Sendable {
    case permissionDenied = "permission_denied"
    case permissionRestricted = "permission_restricted"
    case locationServicesDisabled = "location_services_disabled"
    case providerUnavailable = "provider_unavailable"
    case timeout
    case locationUnavailable = "location_unavailable"
    case invalidConfiguration = "invalid_configuration"
    case invalidLocation = "invalid_location"
    case requestCancelled = "request_cancelled"
    case sdkDisposed = "sdk_disposed"
    case `internal`
}

public struct LocationException: Error, Sendable {
    public let code: LocationErrorCode
    public let message: String
    public let detail: String?

    public init(code: LocationErrorCode, message: String, detail: String? = nil) {
        self.code = code
        self.message = message
        self.detail = detail
    }
}

public enum LocationPermissionAccuracy: Sendable {
    case precise, approximate, none
}

public struct LocationPermission: Sendable {
    public let granted: Bool
    public let accuracy: LocationPermissionAccuracy
    public let canAskAgain: Bool
}

public struct LocationOptions: Sendable {
    public var accuracy: LocationAccuracy
    public var distanceInterval: Double
    public var timeIntervalMs: UInt64
    public var timeoutMs: UInt64
    public var maximumAgeMs: UInt64

    public init(
        accuracy: LocationAccuracy = .balanced,
        distanceInterval: Double = 0,
        timeIntervalMs: UInt64 = 0,
        timeoutMs: UInt64 = 15_000,
        maximumAgeMs: UInt64 = 0
    ) {
        self.accuracy = accuracy
        self.distanceInterval = distanceInterval
        self.timeIntervalMs = timeIntervalMs
        self.timeoutMs = timeoutMs
        self.maximumAgeMs = maximumAgeMs
    }
}

public struct GeoLocation: Sendable {
    public let latitude: Double
    public let longitude: Double
    public let accuracy: Double
    public let altitude: Double?
    public let altitudeAccuracy: Double?
    public let speed: Double?
    public let heading: Double?
    public let timestamp: UInt64
    public let source: String?

    public init(
        latitude: Double,
        longitude: Double,
        accuracy: Double,
        altitude: Double? = nil,
        altitudeAccuracy: Double? = nil,
        speed: Double? = nil,
        heading: Double? = nil,
        timestamp: UInt64,
        source: String? = nil
    ) {
        self.latitude = latitude
        self.longitude = longitude
        self.accuracy = accuracy
        self.altitude = altitude
        self.altitudeAccuracy = altitudeAccuracy
        self.speed = speed
        self.heading = heading
        self.timestamp = timestamp
        self.source = source
    }
}

public enum LocationResult: Sendable {
    case success(GeoLocation)
    case failure(LocationException)
}

public final class LocationSubscription: @unchecked Sendable {
    private let lock = NSLock()
    private var removed = false
    private let onRemove: @Sendable () -> Void

    init(onRemove: @escaping @Sendable () -> Void) {
        self.onRemove = onRemove
    }

    public func remove() {
        lock.lock()
        let shouldRun = !removed
        removed = true
        lock.unlock()
        if shouldRun { onRemove() }
    }
}

func locationError(code: String, message: String, detail: String?) -> LocationException {
    LocationException(code: LocationErrorCode(rawValue: code) ?? .internal, message: message, detail: detail)
}

func isTerminal(_ code: LocationErrorCode) -> Bool {
    switch code {
    case .permissionDenied, .permissionRestricted, .locationServicesDisabled, .providerUnavailable, .sdkDisposed, .requestCancelled:
        return true
    default:
        return false
    }
}
