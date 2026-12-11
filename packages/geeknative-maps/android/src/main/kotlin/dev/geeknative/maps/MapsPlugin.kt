package dev.geeknative.maps

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONArray
import org.json.JSONObject

/**
 * Camera, markers, and events shared by [MapsPlugin] and [MapView].
 */
object MapSession {
    var camera by mutableStateOf(MapCamera(0.0, 0.0, 2.0))
        private set
    var markers by mutableStateOf(emptyList<MapMarker>())
        private set
    private val events = mutableListOf<MapEvent>()

    fun reset() {
        camera = MapCamera(0.0, 0.0, 2.0)
        markers = emptyList()
        events.clear()
    }

    fun moveCamera(next: MapCamera) {
        val clamped = MapGeometry.clamp(next)
        camera = clamped
        events += MapEvent("camera_move", clamped.latitude, clamped.longitude, zoom = clamped.zoom)
    }

    fun clickMarker(marker: MapMarker) {
        events += MapEvent("marker_click", marker.latitude, marker.longitude, id = marker.id, title = marker.title)
    }

    fun clickMap(latitude: Double, longitude: Double) {
        val point = MapGeometry.clamp(MapCamera(latitude, longitude, camera.zoom))
        events += MapEvent("map_click", point.latitude, point.longitude)
    }

    internal fun pendingEvents(): List<MapEvent> = events.toList()

    fun replaceCamera(next: MapCamera) {
        camera = MapGeometry.clamp(next)
    }

    fun replaceMarkers(next: List<MapMarker>) {
        markers = next
    }

    fun takeEvents(): JSONArray {
        val pending = JSONArray()
        events.forEach { event ->
            pending.put(JSONObject()
                .put("kind", event.kind)
                .put("latitude", event.latitude)
                .put("longitude", event.longitude)
                .apply {
                    event.id?.let { put("id", it) }
                    event.zoom?.let { put("zoom", it) }
                    event.title?.let { put("title", it) }
                })
        }
        events.clear()
        return pending
    }
}

/**
 * Host plugin for `geeknative_maps`. One `invoke` entry, same JSON envelope as the other packages.
 */
object MapsPlugin {
    suspend fun invoke(context: Context, method: String, payloadJson: String): String = dispatch(method, payloadJson)

    internal fun dispatch(method: String, payloadJson: String): String {
        return when (method) {
            "set_camera" -> setCamera(payloadJson)
            "get_camera" -> ok(cameraObject(MapSession.camera))
            "set_markers" -> setMarkers(payloadJson)
            "get_markers" -> ok(JSONArray().apply { MapSession.markers.forEach { put(markerObject(it)) } })
            "take_events" -> ok(MapSession.takeEvents())
            else -> err("method_not_found", "Unknown maps method '$method'")
        }
    }

    private fun setCamera(payloadJson: String): String {
        val camera = readCamera(payloadJson) ?: return err("invalid_payload", "set_camera needs latitude, longitude, and zoom")
        MapSession.replaceCamera(camera)
        return ok(null)
    }

    private fun setMarkers(payloadJson: String): String {
        val payload = try {
            JSONArray(payloadJson)
        } catch (_: Exception) {
            return err("invalid_payload", "set_markers needs a marker array")
        }
        val markers = mutableListOf<MapMarker>()
        for (index in 0 until payload.length()) {
            val item = payload.optJSONObject(index) ?: return err("invalid_payload", "each marker needs an id, latitude, and longitude")
            val id = item.optString("id")
            if (id.isEmpty() || !item.has("latitude") || !item.has("longitude")) {
                return err("invalid_payload", "each marker needs an id, latitude, and longitude")
            }
            val point = MapGeometry.clamp(MapCamera(item.getDouble("latitude"), item.getDouble("longitude"), 2.0))
            markers += MapMarker(id, point.latitude, point.longitude, item.optString("title"))
        }
        MapSession.replaceMarkers(markers)
        return ok(null)
    }
}

private fun readCamera(payloadJson: String): MapCamera? {
    val payload = try {
        JSONObject(payloadJson)
    } catch (_: Exception) {
        return null
    }
    if (!payload.has("latitude") || !payload.has("longitude") || !payload.has("zoom")) return null
    return MapCamera(payload.getDouble("latitude"), payload.getDouble("longitude"), payload.getDouble("zoom"))
}

private fun cameraObject(camera: MapCamera): JSONObject = JSONObject()
    .put("latitude", camera.latitude)
    .put("longitude", camera.longitude)
    .put("zoom", camera.zoom)

private fun markerObject(marker: MapMarker): JSONObject = JSONObject()
    .put("id", marker.id)
    .put("latitude", marker.latitude)
    .put("longitude", marker.longitude)
    .put("title", marker.title)

private fun ok(value: Any?): String = JSONObject().put("ok", true).put("data", value ?: JSONObject.NULL).toString()

private fun err(code: String, message: String): String =
    JSONObject().put("ok", false).put("code", code).put("message", message).toString()
