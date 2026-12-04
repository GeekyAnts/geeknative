import Foundation
import GeekNativeLocationFFI

protocol LocationBridge: Sendable {
    func handle(_ inputJson: String) -> String
    func takeEvents() -> String
    func reset() -> String
    func close()
}

extension LocationBridge {
    func close() {}
}

final class CLocationBridge: LocationBridge, @unchecked Sendable {
    private let engine: UnsafeMutableRawPointer
    private let lock = NSLock()
    private var closed = false

    init() {
        engine = geeknative_location_new()
    }

    func handle(_ inputJson: String) -> String {
        inputJson.withCString { take(geeknative_location_handle(engine, $0)) }
    }
    func takeEvents() -> String { take(geeknative_location_take_events(engine)) }
    func reset() -> String { handle(#"{"protocol":1,"kind":"reset"}"#) }
    func close() {
        lock.lock()
        defer { lock.unlock() }
        guard !closed else { return }
        closed = true
        geeknative_location_free(engine)
    }

    private func take(_ ptr: UnsafeMutablePointer<CChar>?) -> String {
        guard let ptr else { return "[]" }
        defer { geeknative_location_free_string(ptr) }
        return String(cString: ptr)
    }
}

@MainActor
protocol LocationSource: AnyObject {
    func getCurrent(requestId: String, generation: UInt64, accuracy: String, timeoutMs: UInt64, maximumAgeMs: UInt64)
    func getLastKnown(requestId: String, generation: UInt64)
    func startUpdates(sessionId: String, generation: UInt64, accuracy: String, distanceInterval: Double, timeIntervalMs: UInt64)
    func stopUpdates(sessionId: String, generation: UInt64)
    func updateConfig(sessionId: String, generation: UInt64, accuracy: String, distanceInterval: Double, timeIntervalMs: UInt64)
    func close()
}

@MainActor
protocol PermissionGateway: AnyObject {
    func request(requestId: String, precise: Bool)
}

@MainActor
protocol LocationSink: AnyObject {
    func onPermission(requestId: String, status: String, canAskAgain: Bool, precise: Bool)
    func onProviderStatus(_ status: String)
    func onCurrent(requestId: String, generation: UInt64, location: GeoLocation?, code: String?, message: String?)
    func onUpdate(sessionId: String, generation: UInt64, location: GeoLocation)
    func onFailed(requestId: String?, sessionId: String?, generation: UInt64, code: String, message: String)
    func onForeground(_ foreground: Bool)
}

/// Drives one location engine turn. The Rust lock is not held while CoreLocation or a listener runs.
@MainActor
final class LocationEngineClient: LocationSink {
    private let bridge: LocationBridge
    private let source: LocationSource
    private let permissions: PermissionGateway
    private let facts: @MainActor () -> [String: Any]
    private let lock = NSLock()
    private var depth = 0
    private var disposed = false
    private var deliveries: [() -> Void] = []
    private var permissionWaiters: [String: CheckedContinuation<LocationPermission, Error>] = [:]
    private var currentWaiters: [String: CheckedContinuation<GeoLocation, Error>] = [:]
    private var lastKnownWaiters: [String: CheckedContinuation<GeoLocation?, Error>] = [:]
    private var watchSession: String?
    private var watchListener: ((LocationResult) -> Void)?
    private var leftover: LocationException?

    init(bridge: LocationBridge, source: LocationSource, permissions: PermissionGateway, facts: @escaping @MainActor () -> [String: Any] = { [:] }) {
        self.bridge = bridge
        self.source = source
        self.permissions = permissions
        self.facts = facts
    }

    func initialize() {
        cycle(input("initialize"))
    }

    func requestPermission() async throws -> LocationPermission {
        try ensureActive()
        let requestId = UUID().uuidString
        return try await withCheckedThrowingContinuation { continuation in
            permissionWaiters[requestId] = continuation
            cycle(stated("request_permission", ["requestId": requestId]))
        }
    }

    func publish(permission: LocationPermission) {
        cycle(input("permission_changed", [
            "status": permission.granted ? "granted" : "denied",
            "canAskAgain": permission.canAskAgain,
            "precise": permission.accuracy == .precise,
        ]))
    }

    func getCurrent(options: LocationOptions) async throws -> GeoLocation {
        try ensureActive()
        try validate(options)
        let requestId = UUID().uuidString
        return try await withCheckedThrowingContinuation { continuation in
            currentWaiters[requestId] = continuation
            cycle(stated("get_current_location", [
                "requestId": requestId,
                "options": optionsObject(options),
            ]))
        }
    }

    func getLastKnown() async throws -> GeoLocation? {
        try ensureActive()
        let requestId = UUID().uuidString
        return try await withCheckedThrowingContinuation { continuation in
            lastKnownWaiters[requestId] = continuation
            cycle(stated("get_last_known", ["requestId": requestId]))
        }
    }

    func watch(options: LocationOptions, listener: @escaping (LocationResult) -> Void) throws -> LocationSubscription {
        try ensureActive()
        try validate(options)
        if watchListener != nil {
            throw LocationException(code: .invalidConfiguration, message: "a tracking subscription is already active")
        }
        let sessionId = UUID().uuidString
        watchSession = sessionId
        watchListener = listener
        cycle(stated("start_tracking", ["sessionId": sessionId, "options": optionsObject(options)]))
        return LocationSubscription { [weak self] in
            Task { @MainActor in
                guard let self else { return }
                if self.watchSession == sessionId {
                    self.watchSession = nil
                    self.watchListener = nil
                }
                self.cycle(self.input("stop_tracking", ["sessionId": sessionId]))
            }
        }
    }

    func updateConfig(options: LocationOptions) throws {
        try ensureActive()
        try validate(options)
        leftover = nil
        cycle(input("update_config", ["options": optionsObject(options)]))
        if let leftover { throw leftover }
    }

    func dispose() {
        guard !disposed else { return }
        disposed = true
        let error = LocationException(code: .sdkDisposed, message: "SDK disposed")
        permissionWaiters.values.forEach { $0.resume(throwing: error) }
        currentWaiters.values.forEach { $0.resume(throwing: error) }
        lastKnownWaiters.values.forEach { $0.resume(throwing: error) }
        permissionWaiters.removeAll()
        currentWaiters.removeAll()
        lastKnownWaiters.removeAll()
        watchListener = nil
        watchSession = nil
        cycle(input("reset"))
        source.close()
        bridge.close()
    }

    func onPermission(requestId: String, status: String, canAskAgain: Bool, precise: Bool) {
        cycle(input("permission_changed", [
            "requestId": requestId,
            "status": status,
            "canAskAgain": canAskAgain,
            "precise": precise,
        ]))
    }

    func onProviderStatus(_ status: String) {
        cycle(input("provider_status_changed", ["status": status]))
    }

    func onCurrent(requestId: String, generation: UInt64, location: GeoLocation?, code: String?, message: String?) {
        var fields: [String: Any] = ["requestId": requestId, "generation": generation]
        if let location { fields["location"] = locationObject(location) }
        if let code { fields["code"] = code }
        if let message { fields["message"] = message }
        cycle(input("current_location_result", fields))
    }

    func onUpdate(sessionId: String, generation: UInt64, location: GeoLocation) {
        cycle(input("location_received", [
            "sessionId": sessionId,
            "generation": generation,
            "location": locationObject(location),
        ]))
    }

    func onFailed(requestId: String?, sessionId: String?, generation: UInt64, code: String, message: String) {
        var fields: [String: Any] = ["generation": generation, "code": code, "message": message]
        if let requestId { fields["requestId"] = requestId }
        if let sessionId { fields["sessionId"] = sessionId }
        cycle(input("location_failed", fields))
    }

    func onForeground(_ foreground: Bool) {
        cycle(input(foreground ? "foreground" : "background"))
    }

    private func cycle(_ json: String) {
        if depth >= 8 { return }
        depth += 1
        defer {
            depth -= 1
            if depth == 0 { flush() }
        }
        lock.lock()
        let actions = bridge.handle(json)
        let events = bridge.takeEvents()
        lock.unlock()
        enqueue(parseArray(events))
        execute(parseArray(actions))
    }

    private func execute(_ actions: [[String: Any]]) {
        var seen = Set<String>()
        for action in actions {
            let op = action["op"] as? String ?? ""
            let key = "\(op)|\(action["requestId"] as? String ?? "")|\(action["sessionId"] as? String ?? "")|\(number(action["generation"]))"
            if !seen.insert(key).inserted { continue }
            switch op {
            case "requestPermission":
                permissions.request(requestId: action["requestId"] as? String ?? "", precise: action["precise"] as? Bool ?? true)
            case "getCurrentLocation":
                source.getCurrent(
                    requestId: action["requestId"] as? String ?? "",
                    generation: number(action["generation"]),
                    accuracy: action["accuracy"] as? String ?? "balanced",
                    timeoutMs: number(action["timeoutMs"]),
                    maximumAgeMs: number(action["maximumAgeMs"])
                )
            case "getLastKnownLocation":
                source.getLastKnown(requestId: action["requestId"] as? String ?? "", generation: number(action["generation"]))
            case "startLocationUpdates":
                source.startUpdates(
                    sessionId: action["sessionId"] as? String ?? "",
                    generation: number(action["generation"]),
                    accuracy: action["accuracy"] as? String ?? "balanced",
                    distanceInterval: action["distanceInterval"] as? Double ?? 0,
                    timeIntervalMs: number(action["timeIntervalMs"])
                )
            case "stopLocationUpdates":
                source.stopUpdates(sessionId: action["sessionId"] as? String ?? "", generation: number(action["generation"]))
            case "updateLocationConfig":
                source.updateConfig(
                    sessionId: action["sessionId"] as? String ?? "",
                    generation: number(action["generation"]),
                    accuracy: action["accuracy"] as? String ?? "balanced",
                    distanceInterval: action["distanceInterval"] as? Double ?? 0,
                    timeIntervalMs: number(action["timeIntervalMs"])
                )
            default:
                break
            }
        }
    }

    private func enqueue(_ events: [[String: Any]]) {
        for event in events {
            switch event["kind"] as? String {
            case "permission":
                deliverPermission(event)
            case "location":
                deliverLocation(event)
            case "error":
                deliverError(event)
            default:
                break
            }
        }
    }

    private func deliverPermission(_ event: [String: Any]) {
        let requestId = event["requestId"] as? String ?? ""
        guard let waiter = permissionWaiters.removeValue(forKey: requestId) else { return }
        let status = event["status"] as? String ?? ""
        deliveries.append {
            if status == "restricted" {
                waiter.resume(throwing: locationError(code: "permission_restricted", message: "location permission is restricted", detail: nil))
            } else if status == "granted" {
                waiter.resume(returning: LocationPermission(
                    granted: true,
                    accuracy: (event["precise"] as? Bool ?? false) ? .precise : .approximate,
                    canAskAgain: true
                ))
            } else {
                waiter.resume(returning: LocationPermission(
                    granted: false,
                    accuracy: .none,
                    canAskAgain: event["canAskAgain"] as? Bool ?? true
                ))
            }
        }
    }

    private func deliverLocation(_ event: [String: Any]) {
        guard let location = readLocation(event["location"] as? [String: Any]) else { return }
        let requestId = event["requestId"] as? String ?? ""
        if !requestId.isEmpty {
            if let waiter = currentWaiters.removeValue(forKey: requestId) {
                deliveries.append { waiter.resume(returning: location) }
            } else if let waiter = lastKnownWaiters.removeValue(forKey: requestId) {
                deliveries.append { waiter.resume(returning: location) }
            }
            return
        }
        guard let listener = watchListener else { return }
        deliveries.append { listener(.success(location)) }
    }

    private func deliverError(_ event: [String: Any]) {
        let error = locationError(
            code: event["code"] as? String ?? "internal",
            message: event["message"] as? String ?? "location failed",
            detail: event["detail"] as? String
        )
        let requestId = event["requestId"] as? String ?? ""
        if !requestId.isEmpty {
            if let waiter = currentWaiters.removeValue(forKey: requestId) {
                deliveries.append { waiter.resume(throwing: error) }
            } else if let waiter = permissionWaiters.removeValue(forKey: requestId) {
                deliveries.append { waiter.resume(throwing: error) }
            } else if let waiter = lastKnownWaiters.removeValue(forKey: requestId) {
                if error.code == .locationUnavailable {
                    deliveries.append { waiter.resume(returning: nil) }
                } else {
                    deliveries.append { waiter.resume(throwing: error) }
                }
            }
            return
        }
        if let listener = watchListener {
            if isTerminal(error.code) {
                watchListener = nil
                watchSession = nil
            }
            deliveries.append { listener(.failure(error)) }
            return
        }
        leftover = error
    }

    private func flush() {
        let pending = deliveries
        deliveries.removeAll()
        pending.forEach { $0() }
    }

    private func ensureActive() throws {
        if disposed { throw LocationException(code: .sdkDisposed, message: "SDK disposed") }
    }

    private func validate(_ options: LocationOptions) throws {
        if !options.distanceInterval.isFinite || options.distanceInterval < 0 {
            throw LocationException(code: .invalidConfiguration, message: "location options are invalid")
        }
    }

    private func stated(_ kind: String, _ fields: [String: Any] = [:]) -> String {
        var object = facts()
        for (key, value) in fields { object[key] = value }
        return input(kind, object)
    }

    private func input(_ kind: String, _ fields: [String: Any] = [:]) -> String {
        var object: [String: Any] = ["protocol": 1, "kind": kind]
        for (key, value) in fields { object[key] = value }
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let text = String(data: data, encoding: .utf8) else { return #"{"kind":"reset"}"# }
        return text
    }

    private func optionsObject(_ options: LocationOptions) -> [String: Any] {
        [
            "accuracy": options.accuracy.rawValue,
            "distanceInterval": options.distanceInterval,
            "timeIntervalMs": options.timeIntervalMs,
            "timeoutMs": options.timeoutMs,
            "maximumAgeMs": options.maximumAgeMs,
        ]
    }

    private func locationObject(_ location: GeoLocation) -> [String: Any] {
        var object: [String: Any] = [
            "latitude": location.latitude,
            "longitude": location.longitude,
            "accuracy": location.accuracy,
            "timestamp": location.timestamp,
        ]
        if let altitude = location.altitude { object["altitude"] = altitude }
        if let altitudeAccuracy = location.altitudeAccuracy { object["altitudeAccuracy"] = altitudeAccuracy }
        if let speed = location.speed { object["speed"] = speed }
        if let heading = location.heading { object["heading"] = heading }
        if let source = location.source { object["source"] = source }
        return object
    }

    private func readLocation(_ raw: [String: Any]?) -> GeoLocation? {
        guard let raw,
              let latitude = raw["latitude"] as? Double,
              let longitude = raw["longitude"] as? Double,
              let accuracy = raw["accuracy"] as? Double else { return nil }
        return GeoLocation(
            latitude: latitude,
            longitude: longitude,
            accuracy: accuracy,
            altitude: raw["altitude"] as? Double,
            altitudeAccuracy: raw["altitudeAccuracy"] as? Double,
            speed: raw["speed"] as? Double,
            heading: raw["heading"] as? Double,
            timestamp: number(raw["timestamp"]),
            source: raw["source"] as? String
        )
    }

    private func parseArray(_ text: String) -> [[String: Any]] {
        guard let data = text.data(using: .utf8),
              let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return array
    }

    private func number(_ value: Any?) -> UInt64 {
        if let number = value as? NSNumber { return number.uint64Value }
        if let number = value as? UInt64 { return number }
        if let number = value as? Int { return UInt64(max(0, number)) }
        return 0
    }
}
