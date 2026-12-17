package app.features.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** The appearance choice. Stored ids are `system`, `light`, and `dark`. */
enum class Appearance {
    SYSTEM,
    LIGHT,
    DARK,
}

/** A missing or unknown stored id is System. */
fun appearanceFromId(stored: String?): Appearance = when (stored) {
    "light" -> Appearance.LIGHT
    "dark" -> Appearance.DARK
    else -> Appearance.SYSTEM
}

fun appearanceId(appearance: Appearance): String = when (appearance) {
    Appearance.SYSTEM -> "system"
    Appearance.LIGHT -> "light"
    Appearance.DARK -> "dark"
}

fun appearanceOptions(): List<Appearance> = listOf(Appearance.SYSTEM, Appearance.LIGHT, Appearance.DARK)

fun appearanceIsDark(appearance: Appearance, systemIsDark: Boolean): Boolean = when (appearance) {
    Appearance.DARK -> true
    Appearance.LIGHT -> false
    Appearance.SYSTEM -> systemIsDark
}

data class SettingsUiState(
    val appearance: Appearance,
)

/** Stores the raw appearance id. Implementations stay in the app. */
interface SettingsRepository {
    val stored: Flow<String?>
    suspend fun persistAppearance(id: String)
}

/** Loads the stored appearance, publishes the choice, and persists a new one. */
class SettingsViewModel(private val repository: SettingsRepository) : ViewModel() {
    private val snapshot = MutableStateFlow(SettingsUiState(appearanceFromId(null)))
    val uiState: StateFlow<SettingsUiState> = snapshot.asStateFlow()

    init {
        viewModelScope.launch {
            snapshot.value = SettingsUiState(appearanceFromId(repository.stored.first()))
        }
    }

    fun selectAppearance(appearance: Appearance) {
        viewModelScope.launch {
            snapshot.value = SettingsUiState(appearance)
            repository.persistAppearance(appearanceId(appearance))
        }
    }
}
