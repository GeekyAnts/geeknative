import CoreLocation
import XCTest
@testable import GeeknativeLocation

final class LocationPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await LocationPlugin.invoke(method: "watch", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("watch") == true)
    }

    func testGetPermissionIsOneOfTheKnownStates() async throws {
        let body = try json(await LocationPlugin.invoke(method: "get_permission", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let state = body["data"] as? String
        XCTAssertTrue(["granted", "denied", "undetermined"].contains(state))
    }

    func testLastKnownLocationIsNullUntilTheHostHasAFix() async throws {
        let body = try json(await LocationPlugin.invoke(method: "get_last_known_location", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let data = body["data"]
        if data is NSNull {
            return
        }
        let fix = try XCTUnwrap(data as? [String: Any])
        XCTAssertNotNil(fix["latitude"])
        XCTAssertNotNil(fix["longitude"])
        XCTAssertNotNil(fix["accuracy"])
        XCTAssertTrue(fix["name"] is String || fix["name"] is NSNull)
    }

    func testAFixKeepsCoordinatesAndClampsANegativeAccuracy() {
        let location = CLLocation(
            coordinate: CLLocationCoordinate2D(latitude: 12.97, longitude: 77.59),
            altitude: 0,
            horizontalAccuracy: -4,
            verticalAccuracy: -1,
            timestamp: Date()
        )
        let fix = locationFix(from: location)
        XCTAssertEqual(fix["latitude"], 12.97)
        XCTAssertEqual(fix["longitude"], 77.59)
        XCTAssertEqual(fix["accuracy"], 0)
    }

    func testPlaceNameJoinsCityRegionAndCountry() {
        XCTAssertEqual(
            placeName(locality: "Bengaluru", region: "Karnataka", country: "India", fallback: "MG Road"),
            "Bengaluru, Karnataka, India"
        )
        XCTAssertEqual(placeName(locality: nil, region: nil, country: nil, fallback: "MG Road"), "MG Road")
        XCTAssertNil(placeName(locality: "  ", region: nil, country: nil, fallback: nil))
        XCTAssertEqual(placeName(locality: "Bengaluru", region: "Bengaluru", country: "India", fallback: nil), "Bengaluru, India")
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
