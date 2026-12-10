import CoreLocation
import Foundation

/// Host plugin for `geeknative_location`. One `invoke` entry, same JSON envelope as a native module.
public enum LocationPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "request_permission":
            return envelope(ok: await LocationHost.shared.requestPermission())
        case "get_permission":
            return envelope(ok: await LocationHost.shared.permission())
        case "get_current_location":
            do {
                return envelope(ok: try await LocationHost.shared.current())
            } catch {
                return envelope(error: "location_unavailable", message: error.localizedDescription)
            }
        case "get_last_known_location":
            return envelope(ok: await LocationHost.shared.lastKnown() as Any?)
        default:
            return envelope(error: "method_not_found", message: "Unknown location method '\(method)'")
        }
    }
}

@MainActor
private final class LocationHost: NSObject {
    static let shared = LocationHost()
    private let manager = CLLocationManager()
    private var permissionWaiters: [CheckedContinuation<String, Never>] = []
    private var locationWaiter: CheckedContinuation<[String: Double], Error>?

    private override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    func permission() -> String {
        map(manager.authorizationStatus)
    }

    func requestPermission() async -> String {
        let status = manager.authorizationStatus
        if status != .notDetermined { return map(status) }
        return await withCheckedContinuation { continuation in
            permissionWaiters.append(continuation)
            manager.requestWhenInUseAuthorization()
        }
    }

    func current() async throws -> [String: Double] {
        if let fix = manager.location.map(fix(from:)) { return fix }
        manager.desiredAccuracy = kCLLocationAccuracyBest
        return try await withCheckedThrowingContinuation { continuation in
            locationWaiter = continuation
            manager.requestLocation()
        }
    }

    func lastKnown() -> [String: Double]? {
        manager.location.map(fix(from:))
    }

    private func map(_ status: CLAuthorizationStatus) -> String {
        switch status {
        case .authorizedAlways, .authorizedWhenInUse: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }

    fileprivate func fix(from location: CLLocation) -> [String: Double] {
        [
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
            "accuracy": max(0, location.horizontalAccuracy),
        ]
    }
}

extension LocationHost: @MainActor CLLocationManagerDelegate {
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = map(manager.authorizationStatus)
        guard status != "undetermined", !permissionWaiters.isEmpty else { return }
        let waiters = permissionWaiters
        permissionWaiters.removeAll()
        for waiter in waiters { waiter.resume(returning: status) }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last, let waiter = locationWaiter else { return }
        locationWaiter = nil
        waiter.resume(returning: fix(from: location))
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard let waiter = locationWaiter else { return }
        locationWaiter = nil
        waiter.resume(throwing: error)
    }
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode location"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode location error"}"#
}
