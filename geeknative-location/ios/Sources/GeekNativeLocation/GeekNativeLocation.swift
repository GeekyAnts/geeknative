import Foundation

/// Foreground location plugin for iOS.
/// Register `GeekNativeLocation.plugin()` with `LogicSdk.registerPlugin(GeekNativeLocation.sdkId, handler: ...)`.
@MainActor
public final class GeekNativeLocation {
    public nonisolated static let sdkId = "location"
    public nonisolated static let version = "0.1.0"
    private static var sharedInstance: GeekNativeLocation?

    private let driver: any GeekNativeLocationDriver

    public init() {
        self.driver = GeekNativeLocationIOSProvider()
    }

    init(driver: any GeekNativeLocationDriver) {
        self.driver = driver
    }

    public func getForegroundPermission() -> Permission {
        driver.getPermission()
    }

    public func requestForegroundPermissions(precise: Bool = true) async throws -> Permission {
        try await driver.requestPermission(precise: precise)
    }

    public func getCurrentPosition(options: Options = Options()) async throws -> Fix {
        try await driver.getCurrent(options: options)
    }

    public func getLastKnownPosition() async throws -> Fix? {
        try await driver.getLastKnown()
    }

    func invokePlugin(method: String, payloadJson: String) async -> String {
        do {
            let payload: [String: Any]
            if payloadJson.isEmpty {
                payload = [:]
            } else if let data = payloadJson.data(using: .utf8),
                      let parsed = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            {
                payload = parsed
            } else {
                payload = [:]
            }

            switch method {
            case "getPermission":
                return Self.okEnvelope(getForegroundPermission().toWireDictionary())
            case "requestPermission":
                let precise = (payload["precise"] as? Bool) ?? true
                let permission = try await requestForegroundPermissions(precise: precise)
                return Self.okEnvelope(permission.toWireDictionary())
            case "getCurrentLocation":
                let rawAccuracy = (payload["accuracy"] as? String) ?? "balanced"
                let accuracy = Accuracy(rawValue: rawAccuracy) ?? .balanced
                let timeoutMs = (payload["timeoutMs"] as? NSNumber)?.uint64Value ?? 15_000
                let maximumAgeMs = (payload["maximumAgeMs"] as? NSNumber)?.uint64Value ?? 0
                let distanceInterval = (payload["distanceInterval"] as? NSNumber)?.doubleValue ?? 0
                let fix = try await getCurrentPosition(
                    options: Options(
                        accuracy: accuracy,
                        distanceInterval: distanceInterval,
                        timeoutMs: timeoutMs,
                        maximumAgeMs: maximumAgeMs
                    )
                )
                return Self.okEnvelope(fix.toWireDictionary())
            case "getLastKnownLocation":
                let fix = try await getLastKnownPosition()
                return Self.okEnvelope(fix?.toWireDictionary())
            default:
                return Self.errEnvelope(
                    code: .invalidConfiguration,
                    message: "Unknown location plugin method '\(method)'"
                )
            }
        } catch let error as Exception {
            return Self.errEnvelope(code: error.code, message: error.message, detail: error.detail)
        } catch {
            return Self.errEnvelope(code: .internal, message: error.localizedDescription)
        }
    }

    @MainActor
    private static func shared() -> GeekNativeLocation {
        if let existing = sharedInstance { return existing }
        let created = GeekNativeLocation()
        sharedInstance = created
        return created
    }

    /// Host plugin handler compatible with `LogicSdk.registerPlugin("location", handler: ...)`.
    public nonisolated static func plugin() -> @Sendable (String, String) async -> String {
        { method, payloadJson in
            let sdk = await MainActor.run { GeekNativeLocation.shared() }
            return await sdk.invokePlugin(method: method, payloadJson: payloadJson)
        }
    }
}
