import CoreLocation
import Foundation

@MainActor
protocol GeekNativeLocationDriver: AnyObject {
    func getPermission() -> GeekNativeLocation.Permission
    func requestPermission(precise: Bool) async throws -> GeekNativeLocation.Permission
    func getCurrent(options: GeekNativeLocation.Options) async throws -> GeekNativeLocation.Fix
    func getLastKnown() async throws -> GeekNativeLocation.Fix?
}

/// Foreground fixes through CoreLocation. Background location mode stays off.
@MainActor
final class GeekNativeLocationIOSProvider: NSObject, GeekNativeLocationDriver {
    private let manager = CLLocationManager()
    private var permissionWaiters: [CheckedContinuation<GeekNativeLocation.Permission, Never>] = []
    private var locationWaiters: [UUID: CheckedContinuation<GeekNativeLocation.Fix, Error>] = [:]
    private var timeoutTasks: [UUID: Task<Void, Never>] = [:]

    override init() {
        super.init()
        manager.delegate = self
    }

    func getPermission() -> GeekNativeLocation.Permission {
        mapPermission(manager.authorizationStatus)
    }

    func requestPermission(precise: Bool) async throws -> GeekNativeLocation.Permission {
        _ = precise
        let status = manager.authorizationStatus
        if status != .notDetermined {
            return mapPermission(status)
        }
        return await withCheckedContinuation { continuation in
            permissionWaiters.append(continuation)
            manager.requestWhenInUseAuthorization()
        }
    }

    func getCurrent(options: GeekNativeLocation.Options) async throws -> GeekNativeLocation.Fix {
        let enabled = await Task.detached { CLLocationManager.locationServicesEnabled() }.value
        guard enabled else {
            throw GeekNativeLocation.Exception(
                code: .locationServicesDisabled,
                message: "location services are disabled"
            )
        }

        if let cached = manager.location, isRecent(cached, maximumAgeMs: options.maximumAgeMs) {
            return cached.toGeekNativeFix(source: "cache")
        }

        apply(accuracy: options.accuracy, distance: options.distanceInterval)
        let id = UUID()
        return try await withCheckedThrowingContinuation { continuation in
            locationWaiters[id] = continuation
            if options.timeoutMs > 0 {
                timeoutTasks[id] = Task { [weak self] in
                    try? await Task.sleep(nanoseconds: options.timeoutMs * 1_000_000)
                    guard !Task.isCancelled else { return }
                    await MainActor.run {
                        guard let self, let waiter = self.locationWaiters.removeValue(forKey: id) else { return }
                        self.timeoutTasks.removeValue(forKey: id)
                        if let cached = self.manager.location, self.isRecent(cached, maximumAgeMs: options.maximumAgeMs) {
                            waiter.resume(returning: cached.toGeekNativeFix(source: "cache"))
                        } else {
                            waiter.resume(throwing: GeekNativeLocation.Exception(code: .timeout, message: "location request timed out"))
                        }
                    }
                }
            }
            manager.requestLocation()
        }
    }

    func getLastKnown() async throws -> GeekNativeLocation.Fix? {
        let enabled = await Task.detached { CLLocationManager.locationServicesEnabled() }.value
        guard enabled else {
            throw GeekNativeLocation.Exception(
                code: .locationServicesDisabled,
                message: "location services are disabled"
            )
        }
        return manager.location?.toGeekNativeFix(source: "cache")
    }
}

extension GeekNativeLocationIOSProvider: @MainActor CLLocationManagerDelegate {
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        guard status != .notDetermined, !permissionWaiters.isEmpty else { return }
        let permission = mapPermission(status)
        let waiters = permissionWaiters
        permissionWaiters.removeAll()
        for waiter in waiters {
            waiter.resume(returning: permission)
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last, !locationWaiters.isEmpty else { return }
        let fix = location.toGeekNativeFix(source: "corelocation")
        let waiters = locationWaiters
        locationWaiters.removeAll()
        for (id, waiter) in waiters {
            timeoutTasks.removeValue(forKey: id)?.cancel()
            waiter.resume(returning: fix)
        }
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard !locationWaiters.isEmpty else { return }
        if (error as NSError).code == CLError.locationUnknown.rawValue, let cached = manager.location {
            let fix = cached.toGeekNativeFix(source: "cache")
            let waiters = locationWaiters
            locationWaiters.removeAll()
            for (id, waiter) in waiters {
                timeoutTasks.removeValue(forKey: id)?.cancel()
                waiter.resume(returning: fix)
            }
            return
        }
        let mapped = mapError(error)
        let waiters = locationWaiters
        locationWaiters.removeAll()
        for (id, waiter) in waiters {
            timeoutTasks.removeValue(forKey: id)?.cancel()
            waiter.resume(throwing: mapped)
        }
    }

    private func isRecent(_ location: CLLocation, maximumAgeMs: UInt64) -> Bool {
        guard maximumAgeMs > 0 else { return false }
        return Date().timeIntervalSince(location.timestamp) * 1000 < Double(maximumAgeMs)
    }

    private func mapPermission(_ status: CLAuthorizationStatus) -> GeekNativeLocation.Permission {
        switch status {
        #if os(iOS)
        case .authorizedAlways, .authorizedWhenInUse:
            let precise = manager.accuracyAuthorization == .fullAccuracy
            return GeekNativeLocation.Permission(
                status: "granted",
                granted: true,
                accuracy: precise ? .precise : .approximate,
                canAskAgain: true
            )
        #else
        case .authorizedAlways:
            let precise = manager.accuracyAuthorization == .fullAccuracy
            return GeekNativeLocation.Permission(
                status: "granted",
                granted: true,
                accuracy: precise ? .precise : .approximate,
                canAskAgain: true
            )
        #endif
        case .restricted:
            return GeekNativeLocation.Permission(status: "restricted", granted: false, accuracy: .none, canAskAgain: false)
        case .denied:
            return GeekNativeLocation.Permission(status: "denied", granted: false, accuracy: .none, canAskAgain: false)
        default:
            return GeekNativeLocation.Permission(status: "unknown", granted: false, accuracy: .none, canAskAgain: true)
        }
    }

    private func apply(accuracy: GeekNativeLocation.Accuracy, distance: Double) {
        switch accuracy {
        case .high: manager.desiredAccuracy = kCLLocationAccuracyBest
        case .low: manager.desiredAccuracy = kCLLocationAccuracyKilometer
        case .lowest: manager.desiredAccuracy = kCLLocationAccuracyThreeKilometers
        case .balanced: manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        }
        manager.distanceFilter = distance > 0 ? distance : kCLDistanceFilterNone
        #if os(iOS)
        manager.pausesLocationUpdatesAutomatically = true
        #endif
    }

    private func mapError(_ error: Error) -> GeekNativeLocation.Exception {
        let code = (error as NSError).code
        switch code {
        case CLError.denied.rawValue:
            return GeekNativeLocation.Exception(code: .permissionDenied, message: "location permission was denied")
        case CLError.locationUnknown.rawValue:
            return GeekNativeLocation.Exception(code: .locationUnavailable, message: "location is unavailable")
        default:
            return GeekNativeLocation.Exception(code: .internal, message: error.localizedDescription)
        }
    }
}

private extension CLLocation {
    nonisolated func toGeekNativeFix(source: String) -> GeekNativeLocation.Fix {
        let tsMillis = max(1, Int64(timestamp.timeIntervalSince1970 * 1000))
        return GeekNativeLocation.Fix(
            latitude: coordinate.latitude,
            longitude: coordinate.longitude,
            accuracy: max(0, horizontalAccuracy),
            altitude: verticalAccuracy >= 0 ? altitude : nil,
            altitudeAccuracy: verticalAccuracy >= 0 ? verticalAccuracy : nil,
            speed: speed >= 0 ? speed : nil,
            heading: course >= 0 ? course : nil,
            timestamp: UInt64(tsMillis),
            source: source
        )
    }
}
