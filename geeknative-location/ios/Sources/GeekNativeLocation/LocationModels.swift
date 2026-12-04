import Foundation

extension GeekNativeLocation {
    public nonisolated enum Accuracy: String, Sendable {
        case high, balanced, low, lowest
    }

    public nonisolated enum ErrorCode: String, Sendable {
        case notInstalled = "not_installed"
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

    public nonisolated struct Exception: Error, Sendable {
        public let code: ErrorCode
        public let message: String
        public let detail: String?

        public init(code: ErrorCode, message: String, detail: String? = nil) {
            self.code = code
            self.message = message
            self.detail = detail
        }
    }

    public nonisolated enum PermissionAccuracy: Sendable {
        case precise, approximate, none
    }

    public nonisolated struct Permission: Sendable {
        public let status: String
        public let granted: Bool
        public let accuracy: PermissionAccuracy
        public let canAskAgain: Bool

        public init(
            status: String,
            granted: Bool,
            accuracy: PermissionAccuracy,
            canAskAgain: Bool
        ) {
            self.status = status
            self.granted = granted
            self.accuracy = accuracy
            self.canAskAgain = canAskAgain
        }

        func toWireDictionary() -> [String: Any] {
            [
                "status": status,
                "granted": granted,
                "precise": accuracy == .precise,
                "canAskAgain": canAskAgain,
            ]
        }
    }

    public nonisolated struct Options: Sendable {
        public var accuracy: Accuracy
        public var distanceInterval: Double
        public var timeoutMs: UInt64
        public var maximumAgeMs: UInt64

        public init(
            accuracy: Accuracy = .balanced,
            distanceInterval: Double = 0,
            timeoutMs: UInt64 = 15_000,
            maximumAgeMs: UInt64 = 0
        ) {
            self.accuracy = accuracy
            self.distanceInterval = distanceInterval
            self.timeoutMs = timeoutMs
            self.maximumAgeMs = maximumAgeMs
        }
    }

    public nonisolated struct Fix: Sendable {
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

        func toWireDictionary() -> [String: Any] {
            var dict: [String: Any] = [
                "latitude": latitude,
                "longitude": longitude,
                "accuracy": accuracy,
                "timestamp": timestamp,
            ]
            if let altitude { dict["altitude"] = altitude }
            if let altitudeAccuracy { dict["altitudeAccuracy"] = altitudeAccuracy }
            if let speed { dict["speed"] = speed }
            if let heading { dict["heading"] = heading }
            if let source { dict["source"] = source }
            return dict
        }
    }

    nonisolated static func okEnvelope(_ data: Any?) -> String {
        let payload: [String: Any] = ["ok": true, "data": data ?? NSNull()]
        guard
            let bytes = try? JSONSerialization.data(withJSONObject: payload),
            let text = String(data: bytes, encoding: .utf8)
        else {
            return #"{"ok":false,"code":"internal","message":"failed to encode location response"}"#
        }
        return text
    }

    nonisolated static func errEnvelope(code: ErrorCode, message: String, detail: String? = nil) -> String {
        var payload: [String: Any] = [
            "ok": false,
            "code": code.rawValue,
            "message": message,
        ]
        if let detail { payload["detail"] = detail }
        guard
            let bytes = try? JSONSerialization.data(withJSONObject: payload),
            let text = String(data: bytes, encoding: .utf8)
        else {
            return #"{"ok":false,"code":"internal","message":"failed to encode location error"}"#
        }
        return text
    }
}
