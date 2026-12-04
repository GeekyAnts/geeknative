import Foundation
import Testing
@testable import GeekNativeLocation

@MainActor
@Suite("geeknative-location")
struct LocationTests {
    @Test("plugin round-trips requestPermission and getCurrentLocation")
    func currentLocationRoundTrip() async throws {
        let driver = FakeDriver(
            granted: true,
            fix: GeoLocation(
                latitude: 12.9716,
                longitude: 77.5946,
                accuracy: 5,
                timestamp: 1_700_000_000_000,
                source: "corelocation"
            )
        )
        let sdk = GeekNativeLocation(driver: driver)

        let permRaw = await sdk.invokePlugin(method: "requestPermission", payloadJson: #"{"precise":true}"#)
        let permJson = try #require(parseJson(permRaw))
        #expect(permJson["ok"] as? Bool == true)
        let permData = try #require(permJson["data"] as? [String: Any])
        #expect(permData["granted"] as? Bool == true)
        #expect(permData["status"] as? String == "granted")

        let fixRaw = await sdk.invokePlugin(
            method: "getCurrentLocation",
            payloadJson: #"{"accuracy":"high","timeoutMs":15000,"maximumAgeMs":0}"#
        )
        let fixJson = try #require(parseJson(fixRaw))
        #expect(fixJson["ok"] as? Bool == true)
        let fixData = try #require(fixJson["data"] as? [String: Any])
        #expect(fixData["latitude"] as? Double == 12.9716)
        #expect(fixData["longitude"] as? Double == 77.5946)
    }

    @Test("permission denial returns denied status and error on location fetch")
    func deniedPermission() async throws {
        let driver = FakeDriver(granted: false, fix: nil)
        let sdk = GeekNativeLocation(driver: driver)

        let permRaw = await sdk.invokePlugin(method: "requestPermission", payloadJson: #"{"precise":true}"#)
        let permJson = try #require(parseJson(permRaw))
        #expect(permJson["ok"] as? Bool == true)
        let permData = try #require(permJson["data"] as? [String: Any])
        #expect(permData["granted"] as? Bool == false)
        #expect(permData["status"] as? String == "denied")

        let fixRaw = await sdk.invokePlugin(method: "getCurrentLocation", payloadJson: "{}")
        let fixJson = try #require(parseJson(fixRaw))
        #expect(fixJson["ok"] as? Bool == false)
        #expect(fixJson["code"] as? String == "permission_denied")
    }
}

private func parseJson(_ raw: String) -> [String: Any]? {
    guard let data = raw.data(using: .utf8) else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
}

@MainActor
private final class FakeDriver: GeekNativeLocationDriver {
    let granted: Bool
    let fix: GeoLocation?

    init(granted: Bool, fix: GeoLocation?) {
        self.granted = granted
        self.fix = fix
    }

    func getPermission() -> LocationPermission {
        LocationPermission(
            status: granted ? "granted" : "denied",
            granted: granted,
            accuracy: granted ? .precise : .none,
            canAskAgain: granted
        )
    }

    func requestPermission(precise: Bool) async throws -> LocationPermission {
        _ = precise
        return getPermission()
    }

    func getCurrent(options: LocationOptions) async throws -> GeoLocation {
        _ = options
        guard granted else {
            throw LocationException(code: .permissionDenied, message: "location permission was denied")
        }
        guard let fix else {
            throw LocationException(code: .locationUnavailable, message: "location is unavailable")
        }
        return fix
    }

    func getLastKnown() async throws -> GeoLocation? {
        fix
    }
}
