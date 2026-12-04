import CoreLocation
import Foundation

/// Foreground fixes through CoreLocation. Background location mode stays off.
/// A later release can set `allowsBackgroundLocationUpdates` behind the same source methods.
@MainActor
final class IOSLocationProvider: NSObject, LocationSource {
    private let manager = CLLocationManager()
    private weak var sink: LocationSink?
    private var current: [String: UInt64] = [:]
    private var timeouts: [String: Task<Void, Never>] = [:]
    private var pendingPermission: String?
    private var watchSession: String?
    private var watchGeneration: UInt64 = 0

    init(sink: LocationSink) {
        self.sink = sink
        super.init()
        manager.delegate = self
    }
}

extension IOSLocationProvider: @MainActor CLLocationManagerDelegate {
    func requestPermission(requestId: String) {
        let status = manager.authorizationStatus
        if status != .notDetermined {
            reportAuthorization(requestId, status)
            return
        }
        pendingPermission = requestId
        manager.requestWhenInUseAuthorization()
    }

    func getCurrent(requestId: String, generation: UInt64, accuracy: String, timeoutMs: UInt64, maximumAgeMs: UInt64) {
        guard servicesAvailable(requestId: requestId, sessionId: nil, generation: generation) else { return }
        if let cached = manager.location, isRecent(cached, maximumAgeMs: maximumAgeMs) {
            sink?.onCurrent(requestId: requestId, generation: generation, location: cached.fix(source: "cache"), code: nil, message: nil)
            return
        }
        current[requestId] = generation
        apply(accuracy: accuracy, distance: 0)
        armTimeout(requestId: requestId, generation: generation, timeoutMs: timeoutMs, maximumAgeMs: maximumAgeMs)
        manager.requestLocation()
    }

    func getLastKnown(requestId: String, generation: UInt64) {
        guard servicesAvailable(requestId: requestId, sessionId: nil, generation: generation) else { return }
        guard let location = manager.location else {
            sink?.onCurrent(requestId: requestId, generation: generation, location: nil, code: "location_unavailable", message: "location is unavailable")
            return
        }
        sink?.onCurrent(requestId: requestId, generation: generation, location: location.fix(source: "cache"), code: nil, message: nil)
    }

    func startUpdates(sessionId: String, generation: UInt64, accuracy: String, distanceInterval: Double, timeIntervalMs: UInt64) {
        guard servicesAvailable(requestId: nil, sessionId: sessionId, generation: generation) else { return }
        watchSession = sessionId
        watchGeneration = generation
        apply(accuracy: accuracy, distance: distanceInterval)
        manager.pausesLocationUpdatesAutomatically = false
        manager.startUpdatingLocation()
        _ = timeIntervalMs
    }

    func stopUpdates(sessionId: String, generation: UInt64) {
        if watchSession == sessionId || watchGeneration == generation {
            manager.stopUpdatingLocation()
            manager.pausesLocationUpdatesAutomatically = true
            watchSession = nil
        }
    }

    func updateConfig(sessionId: String, generation: UInt64, accuracy: String, distanceInterval: Double, timeIntervalMs: UInt64) {
        startUpdates(sessionId: sessionId, generation: generation, accuracy: accuracy, distanceInterval: distanceInterval, timeIntervalMs: timeIntervalMs)
    }

    func close() {
        timeouts.values.forEach { $0.cancel() }
        timeouts.removeAll()
        current.removeAll()
        manager.stopUpdatingLocation()
        watchSession = nil
    }

    func authorization() -> LocationPermission {
        mapPermission(manager.authorizationStatus)
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard let requestId = pendingPermission else { return }
        pendingPermission = nil
        reportAuthorization(requestId, manager.authorizationStatus)
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        let fix = location.fix(source: "corelocation")
        let pending = current
        current.removeAll()
        pending.forEach { requestId, generation in
            timeouts[requestId]?.cancel()
            timeouts[requestId] = nil
            sink?.onCurrent(requestId: requestId, generation: generation, location: fix, code: nil, message: nil)
        }
        if let session = watchSession {
            sink?.onUpdate(sessionId: session, generation: watchGeneration, location: fix)
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if (error as NSError).code == CLError.locationUnknown.rawValue, let cached = manager.location {
            let pending = current
            current.removeAll()
            pending.forEach { requestId, generation in
                timeouts[requestId]?.cancel()
                timeouts[requestId] = nil
                sink?.onCurrent(requestId: requestId, generation: generation, location: cached.fix(source: "cache"), code: nil, message: nil)
            }
            return
        }
        let mapped = mapError(error)
        let pending = current
        current.removeAll()
        pending.forEach { requestId, generation in
            timeouts[requestId]?.cancel()
            timeouts[requestId] = nil
            sink?.onFailed(requestId: requestId, sessionId: nil, generation: generation, code: mapped.code, message: mapped.message)
        }
        if pending.isEmpty, let session = watchSession {
            sink?.onFailed(requestId: nil, sessionId: session, generation: watchGeneration, code: mapped.code, message: mapped.message)
        }
    }

    private func isRecent(_ location: CLLocation, maximumAgeMs: UInt64) -> Bool {
        guard maximumAgeMs > 0 else { return false }
        return Date().timeIntervalSince(location.timestamp) * 1000 < Double(maximumAgeMs)
    }

    private func reportAuthorization(_ requestId: String, _ status: CLAuthorizationStatus) {
        let permission = mapPermission(status)
        let wire: String
        switch status {
        case .authorizedAlways, .authorizedWhenInUse: wire = "granted"
        case .restricted: wire = "restricted"
        default: wire = "denied"
        }
        sink?.onPermission(requestId: requestId, status: wire, canAskAgain: permission.canAskAgain, precise: permission.accuracy == .precise)
    }

    func deviceSnapshot() -> [String: Any] {
        let status = manager.authorizationStatus
        let permission = mapPermission(status)
        let wire: String
        switch status {
        case .authorizedAlways, .authorizedWhenInUse: wire = "granted"
        case .restricted: wire = "restricted"
        case .notDetermined: wire = "unknown"
        default: wire = "denied"
        }
        return [
            "permission": [
                "status": wire,
                "canAskAgain": permission.canAskAgain,
                "precise": permission.accuracy == .precise,
            ],
            "provider": CLLocationManager.locationServicesEnabled() ? "available" : "disabled",
        ]
    }

    private func mapPermission(_ status: CLAuthorizationStatus) -> LocationPermission {
        switch status {
        case .authorizedAlways, .authorizedWhenInUse:
            let precise = manager.accuracyAuthorization == .fullAccuracy
            return LocationPermission(granted: true, accuracy: precise ? .precise : .approximate, canAskAgain: true)
        case .restricted:
            return LocationPermission(granted: false, accuracy: .none, canAskAgain: false)
        case .denied:
            return LocationPermission(granted: false, accuracy: .none, canAskAgain: false)
        default:
            return LocationPermission(granted: false, accuracy: .none, canAskAgain: true)
        }
    }

    private func servicesAvailable(requestId: String?, sessionId: String?, generation: UInt64) -> Bool {
        guard CLLocationManager.locationServicesEnabled() else {
            sink?.onProviderStatus("disabled")
            fail(requestId: requestId, sessionId: sessionId, generation: generation, code: "location_services_disabled", message: "location services are disabled")
            return false
        }
        sink?.onProviderStatus("available")
        return true
    }

    private func fail(requestId: String?, sessionId: String?, generation: UInt64, code: String, message: String) {
        if let requestId {
            sink?.onCurrent(requestId: requestId, generation: generation, location: nil, code: code, message: message)
        } else {
            sink?.onFailed(requestId: nil, sessionId: sessionId, generation: generation, code: code, message: message)
        }
    }

    private func apply(accuracy: String, distance: Double) {
        switch accuracy {
        case "high": manager.desiredAccuracy = kCLLocationAccuracyBest
        case "low": manager.desiredAccuracy = kCLLocationAccuracyKilometer
        case "lowest": manager.desiredAccuracy = kCLLocationAccuracyThreeKilometers
        default: manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        }
        manager.distanceFilter = distance > 0 ? distance : kCLDistanceFilterNone
        manager.pausesLocationUpdatesAutomatically = true
    }

    private func armTimeout(requestId: String, generation: UInt64, timeoutMs: UInt64, maximumAgeMs: UInt64) {
        guard timeoutMs > 0 else { return }
        timeouts[requestId]?.cancel()
        timeouts[requestId] = Task { [weak self] in
            try? await Task.sleep(nanoseconds: timeoutMs * 1_000_000)
            guard !Task.isCancelled else { return }
            await MainActor.run {
                guard let self, self.current[requestId] != nil else { return }
                if let cached = self.manager.location, self.isRecent(cached, maximumAgeMs: maximumAgeMs) {
                    self.current[requestId] = nil
                    self.timeouts[requestId] = nil
                    self.sink?.onCurrent(requestId: requestId, generation: generation, location: cached.fix(source: "cache"), code: nil, message: nil)
                    return
                }
                self.current[requestId] = nil
                self.sink?.onFailed(requestId: requestId, sessionId: nil, generation: generation, code: "timeout", message: "location request timed out")
            }
        }
    }

    private func mapError(_ error: Error) -> (code: String, message: String) {
        let code = (error as NSError).code
        switch code {
        case CLError.denied.rawValue:
            return ("permission_denied", "location permission was denied")
        case CLError.locationUnknown.rawValue:
            return ("location_unavailable", "location is unavailable")
        default:
            return ("internal", error.localizedDescription)
        }
    }
}

private extension CLLocation {
    func fix(source: String) -> GeoLocation {
        GeoLocation(
            latitude: coordinate.latitude,
            longitude: coordinate.longitude,
            accuracy: horizontalAccuracy,
            altitude: verticalAccuracy >= 0 ? altitude : nil,
            altitudeAccuracy: verticalAccuracy >= 0 ? verticalAccuracy : nil,
            speed: speed >= 0 ? speed : nil,
            heading: course >= 0 ? course : nil,
            timestamp: UInt64(timestamp.timeIntervalSince1970 * 1000),
            source: source
        )
    }
}
