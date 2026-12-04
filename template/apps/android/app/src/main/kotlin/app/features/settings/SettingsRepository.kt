package app.features.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import app.generated.viewmodels.SettingsRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map

/** Storage key for the appearance id, shared with the iOS and web apps. */
const val APPEARANCE_STORAGE_KEY = "settings.appearance"

/** Keeps settings in Jetpack DataStore. The stored appearance is the raw id. */
class DataStoreSettingsRepository(private val dataStore: DataStore<Preferences>) : SettingsRepository {
    override val stored: Flow<String?> =
        dataStore.data.map { it[appearanceKey] }

    override suspend fun persistAppearance(id: String) {
        dataStore.edit { it[appearanceKey] = id }
    }

    private companion object {
        val appearanceKey = stringPreferencesKey(APPEARANCE_STORAGE_KEY)
    }
}

/** Keeps settings in memory, for previews and tests. */
class InMemorySettingsRepository(initial: String? = null) : SettingsRepository {
    private val state = MutableStateFlow(initial)

    override val stored: Flow<String?> = state

    override suspend fun persistAppearance(id: String) {
        state.value = id
    }
}
