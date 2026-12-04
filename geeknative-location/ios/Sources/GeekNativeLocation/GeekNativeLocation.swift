import Foundation
import UIKit

/// Foreground location for the app. Request permission, then read a position.
/// The shared Rust engine stays behind this type.
@MainActor
public final class GeekNativeLocation {
    private let client: LocationEngineClient
    private let permissionCheck: () -> LocationPermission
    private var disposed = false
    private var observers: [NSObjectProtocol] = []

    public init() {
        let sink = ForwardingSink()
        let provider = IOSLocationProvider(sink: sink)
        let permissions = CoreLocationPermissionGateway(provider: provider)
        let client = LocationEngineClient(bridge: CLocationBridge(), source: provider, permissions: permissions, facts: { provider.deviceSnapshot() })
        sink.client = client
        self.client = client
        self.permissionCheck = { provider.authorization() }
        client.initialize()
        observers.append(NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak client] _ in
            Task { @MainActor in client?.onForeground(false) }
        })
        observers.append(NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak client] _ in
            Task { @MainActor in client?.onForeground(true) }
        })
    }

    init(client: LocationEngineClient, permissionCheck: @escaping () -> LocationPermission) {
        self.client = client
        self.permissionCheck = permissionCheck
    }

    public func requestForegroundPermissions() async throws -> LocationPermission {
        try ensureActive()
        return try await client.requestPermission()
    }

    public func getForegroundPermission() -> LocationPermission {
        let permission = permissionCheck()
        client.publish(permission: permission)
        return permission
    }

    public func getCurrentPosition(options: LocationOptions = LocationOptions()) async throws -> GeoLocation {
        try ensureActive()
        return try await client.getCurrent(options: options)
    }

    public func getLastKnownPosition() async throws -> GeoLocation? {
        try ensureActive()
        return try await client.getLastKnown()
    }

    public func watchPosition(options: LocationOptions = LocationOptions(), listener: @escaping (LocationResult) -> Void) throws -> LocationSubscription {
        try ensureActive()
        return try client.watch(options: options, listener: listener)
    }

    public func updateConfig(options: LocationOptions) throws {
        try ensureActive()
        try client.updateConfig(options: options)
    }

    public func dispose() {
        guard !disposed else { return }
        disposed = true
        observers.forEach(NotificationCenter.default.removeObserver)
        observers.removeAll()
        client.dispose()
    }

    private func ensureActive() throws {
        if disposed { throw LocationException(code: .sdkDisposed, message: "SDK disposed") }
    }
}

@MainActor
private final class ForwardingSink: LocationSink {
    weak var client: LocationEngineClient?
    func onPermission(requestId: String, status: String, canAskAgain: Bool, precise: Bool) {
        client?.onPermission(requestId: requestId, status: status, canAskAgain: canAskAgain, precise: precise)
    }
    func onProviderStatus(_ status: String) { client?.onProviderStatus(status) }
    func onCurrent(requestId: String, generation: UInt64, location: GeoLocation?, code: String?, message: String?) {
        client?.onCurrent(requestId: requestId, generation: generation, location: location, code: code, message: message)
    }
    func onUpdate(sessionId: String, generation: UInt64, location: GeoLocation) {
        client?.onUpdate(sessionId: sessionId, generation: generation, location: location)
    }
    func onFailed(requestId: String?, sessionId: String?, generation: UInt64, code: String, message: String) {
        client?.onFailed(requestId: requestId, sessionId: sessionId, generation: generation, code: code, message: message)
    }
    func onForeground(_ foreground: Bool) { client?.onForeground(foreground) }
}

@MainActor
private final class CoreLocationPermissionGateway: PermissionGateway {
    private let provider: IOSLocationProvider
    init(provider: IOSLocationProvider) { self.provider = provider }
    func request(requestId: String, precise: Bool) {
        provider.requestPermission(requestId: requestId)
    }
}

enum LocationExamples {
    @MainActor
    static func printCurrent() async throws {
        let location = GeekNativeLocation()
        let permission = try await location.requestForegroundPermissions()
        if permission.granted {
            let current = try await location.getCurrentPosition(options: LocationOptions(accuracy: .high))
            print(current.latitude)
        }
        let subscription = try location.watchPosition(options: LocationOptions(accuracy: .balanced, distanceInterval: 10)) { result in
            switch result {
            case .success(let fix):
                print(fix.latitude)
            case .failure(let error):
                print(error.code.rawValue)
            }
        }
        subscription.remove()
        location.dispose()
    }
}
