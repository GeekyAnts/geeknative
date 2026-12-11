package dev.geeknative.maps

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.MapUiSettings
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.rememberCameraPositionState

/**
 * Google Maps view. The parent owns [camera]. Pan and zoom report the next camera through [onCameraMove].
 * A marker click consumes the tap, so [onMapClick] does not also run.
 */
@Composable
fun MapView(modifier: Modifier = Modifier) {
    val camera = MapSession.camera
    val markers = MapSession.markers
    val clamped = MapGeometry.clamp(camera)
    val currentCamera by rememberUpdatedState(clamped)
    val cameraPositionState = rememberCameraPositionState {
        position = positionOf(clamped)
    }
    LaunchedEffect(clamped.latitude, clamped.longitude, clamped.zoom) {
        val next = positionOf(clamped)
        if (!samePosition(cameraPositionState.position, next)) {
            cameraPositionState.position = next
        }
    }
    LaunchedEffect(cameraPositionState) {
        snapshotFlow { cameraPositionState.isMoving to cameraPositionState.position }
            .collect { (moving, position) ->
                if (moving) return@collect
                val next = MapGeometry.clamp(
                    MapCamera(
                        latitude = position.target.latitude,
                        longitude = position.target.longitude,
                        zoom = position.zoom.toDouble(),
                    ),
                )
                if (!MapGeometry.same(next, currentCamera)) MapSession.moveCamera(next)
            }
    }
    GoogleMap(
        modifier = modifier,
        cameraPositionState = cameraPositionState,
        uiSettings = MapUiSettings(
            zoomControlsEnabled = true,
            zoomGesturesEnabled = true,
            scrollGesturesEnabled = true,
        ),
        onMapClick = { latLng -> MapSession.clickMap(latLng.latitude, latLng.longitude) },
    ) {
        markers.forEach { marker ->
            key(marker.id) {
                val state = remember(marker.id) {
                    MarkerState(position = LatLng(marker.latitude, marker.longitude))
                }
                LaunchedEffect(marker.latitude, marker.longitude) {
                    state.position = LatLng(marker.latitude, marker.longitude)
                }
                Marker(
                    state = state,
                    title = marker.title,
                    onClick = {
                        MapSession.clickMarker(marker)
                        true
                    },
                )
            }
        }
    }
}

private fun positionOf(camera: MapCamera): CameraPosition =
    CameraPosition.fromLatLngZoom(LatLng(camera.latitude, camera.longitude), camera.zoom.toFloat())

private fun samePosition(a: CameraPosition, b: CameraPosition): Boolean =
    MapGeometry.same(
        MapCamera(a.target.latitude, a.target.longitude, a.zoom.toDouble()),
        MapCamera(b.target.latitude, b.target.longitude, b.zoom.toDouble()),
    )
