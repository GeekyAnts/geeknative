package app.features.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.features.notifications.NotificationsRepository
import app.generated.Appearance
import app.generated.AppIdentity
import app.generated.SettingsEffect
import app.generated.SettingsState
import app.generated.SettingsStore
import app.generated.appearanceOptions
import app.generated.selectAppearance as selectAppearanceAction
import app.generated.settingsLoad
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class SettingsUiState(
    val appearance: Appearance,
    val choices: List<Appearance>,
    val notificationsEnabled: Boolean = false,
    val version: String = AppIdentity.VERSION,
    val build: Int = AppIdentity.BUILD,
)

/** Owns the Rust Settings store, publishes its snapshot, and performs its effects. */
class SettingsViewModel(
    private val repository: SettingsRepository,
    private val notificationsRepository: NotificationsRepository,
) : ViewModel() {
    private var store: SettingsStore? = null
    private val gate = Mutex()
    private val snapshot = MutableStateFlow(settingsUiState(settingsLoad(null)))
    val uiState: StateFlow<SettingsUiState> = snapshot.asStateFlow()

    init {
        viewModelScope.launch { seed() }
        viewModelScope.launch {
            notificationsRepository.enabled.collect { enabled ->
                snapshot.value = snapshot.value.copy(notificationsEnabled = enabled)
            }
        }
    }

    /** DataStore emits after launch. The first caller creates the store from that id. */
    private suspend fun seed(): SettingsStore = gate.withLock {
        store ?: SettingsStore(repository.storedAppearance.first().id).also {
            store = it
            snapshot.value = settingsUiState(it.state()).copy(notificationsEnabled = snapshot.value.notificationsEnabled)
        }
    }

    fun selectAppearance(appearance: Appearance) {
        viewModelScope.launch {
            val current = seed()
            val effects = current.dispatch(selectAppearanceAction(appearance))
            snapshot.value = settingsUiState(current.state())
            effects.forEach { effect ->
                when (effect) {
                    is SettingsEffect.PersistAppearance -> repository.setStoredAppearance(effect.id)
                }
            }
        }
    }

    fun setNotificationsEnabled(enabled: Boolean) {
        viewModelScope.launch { notificationsRepository.setEnabled(enabled) }
    }

    override fun onCleared() {
        store?.destroy()
        store = null
    }
}

internal fun settingsUiState(state: SettingsState) = SettingsUiState(
    appearance = state.appearance,
    choices = appearanceOptions(),
)
