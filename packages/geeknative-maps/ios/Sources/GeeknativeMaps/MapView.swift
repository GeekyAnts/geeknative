import MapKit
import SwiftUI

/// MapKit view of the camera and markers stored by `MapsPlugin`.
public struct MapView: View {
    @ObservedObject private var session = MapSession.shared
    @State private var position: MapCameraPosition
    @State private var selection: String?

    public init() {
        _position = State(initialValue: Self.position(for: MapSession.shared.camera))
        _selection = State(initialValue: nil)
    }

    public var body: some View {
        MapReader { proxy in
            Map(position: $position, selection: $selection) {
                ForEach(session.markers) { marker in
                    Marker(marker.title, coordinate: CLLocationCoordinate2D(latitude: marker.latitude, longitude: marker.longitude))
                        .tag(marker.id)
                }
            }
            .mapControls {
                MapCompass()
                MapScaleView()
            }
            .overlay(alignment: .topTrailing) {
                VStack(spacing: 8) {
                    zoomButton(title: "Zoom in", systemImage: "plus") {
                        session.moveCamera(MapCamera(latitude: session.camera.latitude, longitude: session.camera.longitude, zoom: session.camera.zoom + 1))
                    }
                    zoomButton(title: "Zoom out", systemImage: "minus") {
                        session.moveCamera(MapCamera(latitude: session.camera.latitude, longitude: session.camera.longitude, zoom: session.camera.zoom - 1))
                    }
                }
                .padding(8)
            }
            .onMapCameraChange(frequency: .onEnd) { context in
                let next = Self.camera(from: context.camera)
                if next != session.camera {
                    session.moveCamera(next)
                }
            }
            .simultaneousGesture(
                SpatialTapGesture().onEnded { event in
                    guard let coordinate = proxy.convert(event.location, from: .local) else { return }
                    if let marker = MapGeometry.marker(
                        nearLatitude: coordinate.latitude,
                        longitude: coordinate.longitude,
                        zoom: session.camera.zoom,
                        markers: session.markers
                    ) {
                        selection = marker.id
                        session.clickMarker(marker)
                    } else {
                        selection = nil
                        session.clickMap(latitude: coordinate.latitude, longitude: coordinate.longitude)
                    }
                }
            )
        }
        .onChange(of: session.camera) { _, next in
            position = Self.position(for: next)
        }
    }

    private func zoomButton(title: String, systemImage: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .frame(width: 32, height: 32)
        }
        .buttonStyle(.bordered)
        .accessibilityLabel(title)
    }

    private static func position(for camera: MapCamera) -> MapCameraPosition {
        let clamped = MapGeometry.clamp(camera)
        return .camera(
            MapKit.MapCamera(
                centerCoordinate: CLLocationCoordinate2D(latitude: clamped.latitude, longitude: clamped.longitude),
                distance: MapGeometry.distance(zoom: clamped.zoom, latitude: clamped.latitude),
                heading: 0,
                pitch: 0
            )
        )
    }

    private static func camera(from mapCamera: MapKit.MapCamera) -> MapCamera {
        let center = mapCamera.centerCoordinate
        return MapGeometry.clamp(
            MapCamera(
                latitude: center.latitude,
                longitude: center.longitude,
                zoom: MapGeometry.zoom(distance: mapCamera.distance, latitude: center.latitude)
            )
        )
    }
}
