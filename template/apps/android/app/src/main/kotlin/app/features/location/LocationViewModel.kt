package app.features.location

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.geeknative.location.GeekNativeLocation
import com.geeknative.location.GeoLocation
import com.geeknative.location.LocationAccuracy
import com.geeknative.location.LocationErrorCode
import com.geeknative.location.LocationException
import com.geeknative.location.LocationOptions
import java.util.Locale
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class LocationMessage {
    Finding,
    Denied,
    Unavailable,
}

data class LocationUiState(
    val latitude: String? = null,
    val longitude: String? = null,
    val busy: Boolean = false,
    val message: LocationMessage? = null,
)

/** Reads one foreground fix and exposes it as text for the Location screen. */
class LocationViewModel(
    private val readLocation: suspend () -> GeoLocation,
) : ViewModel() {
    private val state = MutableStateFlow(LocationUiState())
    val uiState: StateFlow<LocationUiState> = state.asStateFlow()

    fun locate() {
        if (state.value.busy) return
        viewModelScope.launch {
            state.update { it.copy(busy = true, message = LocationMessage.Finding) }
            try {
                val fix = readLocation()
                state.update {
                    it.copy(
                        busy = false,
                        latitude = formatCoordinate(fix.latitude),
                        longitude = formatCoordinate(fix.longitude),
                        message = null,
                    )
                }
            } catch (error: LocationException) {
                val message = when (error.code) {
                    LocationErrorCode.PERMISSION_DENIED, LocationErrorCode.PERMISSION_RESTRICTED -> LocationMessage.Denied
                    else -> LocationMessage.Unavailable
                }
                state.update { it.copy(busy = false, latitude = null, longitude = null, message = message) }
            } catch (_: Throwable) {
                state.update { it.copy(busy = false, latitude = null, longitude = null, message = LocationMessage.Unavailable) }
            }
        }
    }

    companion object {
        fun device(context: Context): LocationViewModel = LocationViewModel {
            val location = GeekNativeLocation.create(context.applicationContext)
            val permission = location.requestForegroundPermissions()
            if (!permission.granted) {
                throw LocationException(LocationErrorCode.PERMISSION_DENIED, "location permission was denied")
            }
            location.getCurrentPosition(LocationOptions(accuracy = LocationAccuracy.HIGH))
        }
    }
}

internal fun formatCoordinate(value: Double): String = String.format(Locale.US, "%.6f", value)
