package dev.geeknative.maps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class MapCameraTest {
    @Before
    fun reset() {
        MapSession.reset()
    }
    @Test
    fun clampZoomLatitudeAndLongitude() {
        val camera = MapGeometry.clamp(MapCamera(latitude = 100.0, longitude = 190.0, zoom = 40.0))
        assertEquals(18.0, camera.zoom, 0.0)
        assertEquals(MapGeometry.MAX_LATITUDE, camera.latitude, 1e-9)
        assertEquals(-170.0, camera.longitude, 1e-9)

        val low = MapGeometry.clamp(MapCamera(latitude = -100.0, longitude = -190.0, zoom = 0.0))
        assertEquals(1.0, low.zoom, 0.0)
        assertEquals(-MapGeometry.MAX_LATITUDE, low.latitude, 1e-9)
        assertEquals(170.0, low.longitude, 1e-9)
    }

    @Test
    fun markerLookupById() {
        val markers = listOf(
            MapMarker("a", 1.0, 2.0, "A"),
            MapMarker("b", 3.0, 4.0, "B"),
        )
        assertEquals("B", MapGeometry.marker(markers, "b")?.title)
        assertNull(MapGeometry.marker(markers, "missing"))
    }

    @Test
    fun replaceCameraDoesNotRecordAnEvent() {
        MapSession.replaceCamera(MapCamera(12.97, 77.59, 12.0))
        assertEquals(12.97, MapSession.camera.latitude, 1e-6)
        assertTrue(MapSession.pendingEvents().isEmpty())
    }

    @Test
    fun markerClickIsNotAMapClick() {
        MapSession.clickMarker(MapMarker("cafe", 12.97, 77.59, "Cafe"))
        val events = MapSession.pendingEvents()
        assertEquals(1, events.size)
        assertEquals("marker_click", events[0].kind)
        assertEquals("cafe", events[0].id)
    }
}
