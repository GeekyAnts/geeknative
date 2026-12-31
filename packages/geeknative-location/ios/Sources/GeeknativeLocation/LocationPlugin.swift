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
    private let geocoder = CLGeocoder()
    private var permissionWaiters: [CheckedContinuation<String, Never>] = []
    private var locationWaiter: CheckedContinuation<CLLocation, Error>?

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

    func current() async throws -> [String: Any] {
        let location: CLLocation
        if let cached = manager.location {
            location = cached
        } else {
            manager.desiredAccuracy = kCLLocationAccuracyBest
            location = try await withCheckedThrowingContinuation { continuation in
                locationWaiter = continuation
                manager.requestLocation()
            }
        }
        return await namedFix(from: location)
    }

    func lastKnown() async -> [String: Any]? {
        guard let location = manager.location else { return nil }
        return await namedFix(from: location)
    }

    private func namedFix(from location: CLLocation) async -> [String: Any] {
        var fix: [String: Any] = locationFix(from: location)
        if let name = await reverseGeocode(location) {
            fix["name"] = name
        } else {
            fix["name"] = NSNull()
        }
        return fix
    }

    private func reverseGeocode(_ location: CLLocation) async -> String? {
        await withCheckedContinuation { continuation in
            let finish = ResumeOnce(continuation)
            geocoder.cancelGeocode()
            geocoder.reverseGeocodeLocation(location) { placemarks, _ in
                finish.resume(placemarks?.first.flatMap { placeName(from: $0) })
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
                self?.geocoder.cancelGeocode()
                finish.resume(nil)
            }
        }
    }

    private func map(_ status: CLAuthorizationStatus) -> String {
        switch status {
        case .authorizedAlways, .authorizedWhenInUse: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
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
        waiter.resume(returning: location)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard let waiter = locationWaiter else { return }
        locationWaiter = nil
        waiter.resume(throwing: error)
    }
}

private final class ResumeOnce: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<String?, Never>?

    init(_ continuation: CheckedContinuation<String?, Never>) {
        self.continuation = continuation
    }

    func resume(_ value: String?) {
        lock.lock()
        let continuation = self.continuation
        self.continuation = nil
        lock.unlock()
        continuation?.resume(returning: value)
    }
}

func locationFix(from location: CLLocation) -> [String: Double] {
    [
        "latitude": location.coordinate.latitude,
        "longitude": location.coordinate.longitude,
        "accuracy": max(0, location.horizontalAccuracy),
    ]
}

func placeName(from placemark: CLPlacemark) -> String? {
    placeName(
        locality: placemark.locality ?? placemark.subLocality ?? placemark.name,
        region: placemark.administrativeArea,
        country: placemark.country,
        fallback: placemark.name
    )
}

func placeName(locality: String?, region: String?, country: String?, fallback: String?) -> String? {
    var parts: [String] = []
    for value in [locality, region, country, fallback] {
        guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { continue }
        if parts.contains(trimmed) { continue }
        parts.append(trimmed)
        if parts.count == 3 { break }
    }
    return parts.isEmpty ? nil : parts.joined(separator: ", ")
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
