package app.features.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.features.notifications.NotificationsRepository
import app.generated.Appearance
import app.generated.AppIdentity
import app.generated.SettingsEffect
import app.generated.SettingsState
import app.generated.appearanceOptions
import app.generated.selectAppearance as selectAppearanceAction
import app.generated.settingsLoad
import app.generated.settingsReduce
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class SettingsUiState(
    val appearance: Appearance,
    val choices: List<Appearance>,
    val notificationsEnabled: Boolean = false,
    val version: String = AppIdentity.VERSION,
    val build: Int = AppIdentity.BUILD,
)

/** Renders Settings state from Rust and performs its effects. */
class SettingsViewModel(
    private val repository: SettingsRepository,
    private val notificationsRepository: NotificationsRepository,
) : ViewModel() {
    val uiState: StateFlow<SettingsUiState> = combine(
        repository.storedAppearance,
        notificationsRepository.enabled,
    ) { stored, notificationsEnabled ->
        settingsUiState(settingsLoad(stored.id)).copy(notificationsEnabled = notificationsEnabled)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), settingsUiState(settingsLoad(null)))

    fun selectAppearance(appearance: Appearance) {
        val step = settingsReduce(SettingsState(uiState.value.appearance), selectAppearanceAction(appearance))
        viewModelScope.launch {
            step.effects.forEach { effect ->
                when (effect) {
                    is SettingsEffect.PersistAppearance -> repository.setStoredAppearance(effect.id)
                }
            }
        }
    }

    fun setNotificationsEnabled(enabled: Boolean) {
        viewModelScope.launch { notificationsRepository.setEnabled(enabled) }
    }
}

internal fun settingsUiState(state: SettingsState) = SettingsUiState(
    appearance = state.appearance,
    choices = appearanceOptions(),
)
