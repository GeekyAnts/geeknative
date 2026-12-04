package app.features.settings

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map

/** Storage key for the appearance id, shared with the iOS and web apps. */
const val APPEARANCE_STORAGE_KEY = "settings.appearance"

/** A raw stored id. Null [id] means nothing is stored. Interpreting it is `settingsLoad`'s job. */
data class StoredAppearance(val id: String?)

/** Stores the user's preferences. Screens use whichever implementation AppContainer provides. */
interface SettingsRepository {
    val storedAppearance: Flow<StoredAppearance>

    suspend fun setStoredAppearance(id: String)
}

/** Keeps settings in Jetpack DataStore. */
class DataStoreSettingsRepository(private val dataStore: DataStore<Preferences>) : SettingsRepository {
    override val storedAppearance: Flow<StoredAppearance> =
        dataStore.data.map { StoredAppearance(it[appearanceKey]) }

    override suspend fun setStoredAppearance(id: String) {
        dataStore.edit { it[appearanceKey] = id }
    }

    private companion object {
        val appearanceKey = stringPreferencesKey(APPEARANCE_STORAGE_KEY)
    }
}

/** Keeps settings in memory, for previews and tests. */
class InMemorySettingsRepository(initial: String? = null) : SettingsRepository {
    private val state = MutableStateFlow(StoredAppearance(initial))

    override val storedAppearance: Flow<StoredAppearance> = state

    override suspend fun setStoredAppearance(id: String) {
        state.value = StoredAppearance(id)
    }
}
