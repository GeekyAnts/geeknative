package dev.geeknative.maps

data class MapCamera(
    val latitude: Double,
    val longitude: Double,
    val zoom: Double,
)

data class MapMarker(
    val id: String,
    val latitude: Double,
    val longitude: Double,
    val title: String,
)

data class MapEvent(
    val kind: String,
    val latitude: Double,
    val longitude: Double,
    val id: String? = null,
    val zoom: Double? = null,
    val title: String? = null,
)

object MapGeometry {
    const val MAX_LATITUDE = 85.0511287798066
    const val MIN_ZOOM = 1.0
    const val MAX_ZOOM = 18.0

    fun clamp(camera: MapCamera): MapCamera = MapCamera(
        latitude = camera.latitude.coerceIn(-MAX_LATITUDE, MAX_LATITUDE),
        longitude = wrap(camera.longitude),
        zoom = camera.zoom.coerceIn(MIN_ZOOM, MAX_ZOOM),
    )

    fun marker(markers: List<MapMarker>, id: String): MapMarker? = markers.firstOrNull { it.id == id }

    fun same(a: MapCamera, b: MapCamera): Boolean {
        return kotlin.math.abs(a.latitude - b.latitude) < 1e-6 &&
            kotlin.math.abs(a.longitude - b.longitude) < 1e-6 &&
            kotlin.math.abs(a.zoom - b.zoom) < 1e-4
    }

    private fun wrap(longitude: Double): Double {
        if (!longitude.isFinite()) return 0.0
        val turns = (longitude + 180.0) % 360.0
        val positive = if (turns < 0) turns + 360.0 else turns
        return positive - 180.0
    }
}
