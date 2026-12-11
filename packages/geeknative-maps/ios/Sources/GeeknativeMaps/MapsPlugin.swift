import Foundation

/// Camera, markers, and events shared by `MapsPlugin` and `MapView`.
@MainActor
final class MapSession: ObservableObject {
    static let shared = MapSession()

    @Published private(set) var camera = MapCamera(latitude: 0, longitude: 0, zoom: 2)
    @Published private(set) var markers: [MapMarker] = []
    private var events: [[String: Any]] = []

    func reset() {
        camera = MapCamera(latitude: 0, longitude: 0, zoom: 2)
        markers = []
        events = []
    }

    func handle(method: String, payloadJson: String) -> String {
        switch method {
        case "set_camera":
            guard let camera = Self.camera(from: payloadJson) else {
                return envelope(error: "invalid_payload", message: "set_camera needs latitude, longitude, and zoom")
            }
            self.camera = MapGeometry.clamp(camera)
            return envelope(ok: NSNull())
        case "get_camera":
            return envelope(ok: Self.object(from: camera))
        case "set_markers":
            if let message = replaceMarkers(payloadJson) {
                return envelope(error: "invalid_payload", message: message)
            }
            return envelope(ok: NSNull())
        case "get_markers":
            return envelope(ok: markers.map(Self.object(from:)))
        case "take_events":
            let pending = events
            events = []
            return envelope(ok: pending)
        default:
            return envelope(error: "method_not_found", message: "Unknown maps method '\(method)'")
        }
    }

    /// A person moved the map. Records `camera_move`. `set_camera` does not.
    func moveCamera(_ camera: MapCamera) {
        let next = MapGeometry.clamp(camera)
        self.camera = next
        events.append(["kind": "camera_move", "latitude": next.latitude, "longitude": next.longitude, "zoom": next.zoom])
    }

    func clickMarker(_ marker: MapMarker) {
        events.append([
            "kind": "marker_click",
            "id": marker.id,
            "latitude": marker.latitude,
            "longitude": marker.longitude,
            "title": marker.title,
        ])
    }

    func clickMap(latitude: Double, longitude: Double) {
        let point = MapGeometry.clamp(MapCamera(latitude: latitude, longitude: longitude, zoom: camera.zoom))
        events.append(["kind": "map_click", "latitude": point.latitude, "longitude": point.longitude])
    }

    private static func camera(from payloadJson: String) -> MapCamera? {
        guard let object = jsonObject(payloadJson) as? [String: Any],
              let latitude = number(object["latitude"]),
              let longitude = number(object["longitude"]),
              let zoom = number(object["zoom"]) else { return nil }
        return MapCamera(latitude: latitude, longitude: longitude, zoom: zoom)
    }

    private func replaceMarkers(_ payloadJson: String) -> String? {
        guard let rows = Self.jsonObject(payloadJson) as? [Any] else {
            return "set_markers needs a marker array"
        }
        var next: [MapMarker] = []
        for row in rows {
            guard let object = row as? [String: Any],
                  let id = object["id"] as? String, !id.isEmpty,
                  let latitude = Self.number(object["latitude"]),
                  let longitude = Self.number(object["longitude"]) else {
                return "each marker needs an id, latitude, and longitude"
            }
            let point = MapGeometry.clamp(MapCamera(latitude: latitude, longitude: longitude, zoom: 2))
            next.append(MapMarker(id: id, latitude: point.latitude, longitude: point.longitude, title: object["title"] as? String ?? ""))
        }
        markers = next
        return nil
    }

    private static func object(from camera: MapCamera) -> [String: Double] {
        ["latitude": camera.latitude, "longitude": camera.longitude, "zoom": camera.zoom]
    }

    private static func object(from marker: MapMarker) -> [String: Any] {
        ["id": marker.id, "latitude": marker.latitude, "longitude": marker.longitude, "title": marker.title]
    }

    private static func jsonObject(_ payloadJson: String) -> Any? {
        guard let data = payloadJson.data(using: .utf8) else { return nil }
        return try? JSONSerialization.jsonObject(with: data)
    }

    private static func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }
}

/// Host plugin for `geeknative_maps`. One `invoke` entry, same JSON envelope as the other packages.
public enum MapsPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MapSession.shared.handle(method: method, payloadJson: payloadJson)
    }
}

private func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode maps"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode maps error"}"#
}
