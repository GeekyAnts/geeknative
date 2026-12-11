import Foundation

/// Center and zoom of the map. `zoom` is a Web Mercator level from 1 to 18.
public struct MapCamera: Equatable, Sendable {
    public var latitude: Double
    public var longitude: Double
    public var zoom: Double

    public init(latitude: Double, longitude: Double, zoom: Double) {
        self.latitude = latitude
        self.longitude = longitude
        self.zoom = zoom
    }
}

/// A pin on the map.
public struct MapMarker: Identifiable, Equatable, Sendable {
    public var id: String
    public var latitude: Double
    public var longitude: Double
    public var title: String

    public init(id: String, latitude: Double, longitude: Double, title: String) {
        self.id = id
        self.latitude = latitude
        self.longitude = longitude
        self.title = title
    }
}

enum MapGeometry {
    static let maxLatitude = 85.0511287798066
    static let minZoom = 1.0
    static let maxZoom = 18.0
    /// Ground resolution at zoom 0, in meters per pixel, at the equator.
    static let metersPerPixelAtZoomZero = 156543.03392
    private static let hitPixels = 24.0

    static func clamp(_ camera: MapCamera) -> MapCamera {
        MapCamera(
            latitude: min(max(camera.latitude, -maxLatitude), maxLatitude),
            longitude: wrap(camera.longitude),
            zoom: min(max(camera.zoom, minZoom), maxZoom)
        )
    }

    /// MapKit camera distance for one 256-pixel tile at `zoom`.
    static func distance(zoom: Double, latitude: Double) -> Double {
        let camera = clamp(MapCamera(latitude: latitude, longitude: 0, zoom: zoom))
        let lat = camera.latitude * .pi / 180
        return metersPerPixelAtZoomZero * cos(lat) / pow(2, camera.zoom) * 256
    }

    static func zoom(distance: Double, latitude: Double) -> Double {
        let camera = clamp(MapCamera(latitude: latitude, longitude: 0, zoom: minZoom))
        let lat = camera.latitude * .pi / 180
        let cosine = max(cos(lat), 1e-6)
        guard distance > 0 else { return maxZoom }
        let zoom = log2(metersPerPixelAtZoomZero * cosine * 256 / distance)
        return min(max(zoom, minZoom), maxZoom)
    }

    static func marker(id: String, in markers: [MapMarker]) -> MapMarker? {
        markers.first { $0.id == id }
    }

    /// The topmost marker within 24 pixels of the coordinate, if one is that close.
    static func marker(nearLatitude latitude: Double, longitude: Double, zoom: Double, markers: [MapMarker]) -> MapMarker? {
        let camera = clamp(MapCamera(latitude: latitude, longitude: longitude, zoom: zoom))
        let lat = camera.latitude * .pi / 180
        let metersPerPixel = metersPerPixelAtZoomZero * cos(lat) / pow(2, camera.zoom)
        let radius = hitPixels * metersPerPixel
        var found: MapMarker?
        for marker in markers {
            if haversine(camera.latitude, camera.longitude, marker.latitude, marker.longitude) <= radius {
                found = marker
            }
        }
        return found
    }

    private static func wrap(_ longitude: Double) -> Double {
        guard longitude.isFinite else { return 0 }
        let turns = (longitude + 180).truncatingRemainder(dividingBy: 360)
        let positive = turns < 0 ? turns + 360 : turns
        return positive - 180
    }

    private static func haversine(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
        let earth = 6_371_000.0
        let p1 = lat1 * .pi / 180
        let p2 = lat2 * .pi / 180
        let dLat = (lat2 - lat1) * .pi / 180
        let dLon = (lon2 - lon1) * .pi / 180
        let a = sin(dLat / 2) * sin(dLat / 2) + cos(p1) * cos(p2) * sin(dLon / 2) * sin(dLon / 2)
        return 2 * earth * asin(min(1, sqrt(a)))
    }
}
