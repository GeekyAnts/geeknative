import XCTest
@testable import GeeknativeMaps

final class MapCameraTests: XCTestCase {
    func testDistanceRoundTrip() {
        let distance = MapGeometry.distance(zoom: 12, latitude: 12.97)
        let zoom = MapGeometry.zoom(distance: distance, latitude: 12.97)
        XCTAssertEqual(zoom, 12, accuracy: 1e-6)
    }

    func testZoomOneAtTheEquator() {
        let distance = MapGeometry.distance(zoom: 1, latitude: 0)
        XCTAssertEqual(distance, 156543.03392 / 2 * 256, accuracy: 0.01)
    }

    func testClamp() {
        let camera = MapGeometry.clamp(MapCamera(latitude: 100, longitude: 190, zoom: 40))
        XCTAssertEqual(camera.zoom, 18, accuracy: 0)
        XCTAssertLessThan(camera.latitude, 85.06)
        XCTAssertEqual(camera.longitude, -170, accuracy: 1e-9)
    }

    func testMarkerLookupById() {
        let markers = [
            MapMarker(id: "a", latitude: 1, longitude: 2, title: "A"),
            MapMarker(id: "b", latitude: 3, longitude: 4, title: "B"),
        ]
        XCTAssertEqual(MapGeometry.marker(id: "b", in: markers)?.title, "B")
        XCTAssertNil(MapGeometry.marker(id: "missing", in: markers))
    }

    func testANearbyMarkerIsNotAMapClick() {
        let marker = MapMarker(id: "cafe", latitude: 12.97, longitude: 77.59, title: "Cafe")
        let hit = MapGeometry.marker(nearLatitude: 12.97, longitude: 77.59, zoom: 16, markers: [marker])
        XCTAssertEqual(hit?.id, "cafe")
        let miss = MapGeometry.marker(nearLatitude: 13.2, longitude: 77.59, zoom: 16, markers: [marker])
        XCTAssertNil(miss)
    }

    func testUnknownMethodIsAnErrorEnvelope() async throws {
        await MapSession.shared.reset()
        let body = try await json(MapsPlugin.invoke(method: "fly", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
    }

    func testSetCameraDoesNotRecordAnEvent() async throws {
        await MapSession.shared.reset()
        let set = try await json(MapsPlugin.invoke(method: "set_camera", payloadJson: #"{"latitude":12.97,"longitude":77.59,"zoom":12}"#))
        XCTAssertEqual(set["ok"] as? Bool, true)
        let camera = try await json(MapsPlugin.invoke(method: "get_camera", payloadJson: "{}"))
        let data = try XCTUnwrap(camera["data"] as? [String: Any])
        XCTAssertEqual(number(data["latitude"]), 12.97)
        XCTAssertEqual(number(data["zoom"]), 12)
        let events = try await json(MapsPlugin.invoke(method: "take_events", payloadJson: "{}"))
        XCTAssertEqual((events["data"] as? [Any])?.count, 0)
    }

    func testMarkerClickIsNotAMapClick() async throws {
        await MapSession.shared.reset()
        await MapSession.shared.clickMarker(MapMarker(id: "cafe", latitude: 12.97, longitude: 77.59, title: "Cafe"))
        let events = try await json(MapsPlugin.invoke(method: "take_events", payloadJson: "{}"))
        let rows = try XCTUnwrap(events["data"] as? [[String: Any]])
        XCTAssertEqual(rows.count, 1)
        XCTAssertEqual(rows[0]["kind"] as? String, "marker_click")
        XCTAssertEqual(rows[0]["id"] as? String, "cafe")
        let again = try await json(MapsPlugin.invoke(method: "take_events", payloadJson: "{}"))
        XCTAssertEqual((again["data"] as? [Any])?.count, 0)
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }
}
