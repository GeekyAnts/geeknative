package app.features.settings

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import app.generated.AppIdentity
import app.generated.Appearance
import app.generated.SettingsEffect
import app.generated.appearanceIsDark
import app.generated.selectAppearance as selectAppearanceAction
import app.generated.settingsLoad
import app.generated.settingsReduce
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsTest {
    @get:Rule
    val folder = TemporaryFolder()

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    /** A DataStore-backed repository over [file], living in its own scope (one "app launch"). */
    private fun launchRepository(file: File, scope: CoroutineScope) =
        DataStoreSettingsRepository(PreferenceDataStoreFactory.create(scope = scope, produceFile = { file }))

    @Test
    fun `AC-settings-1 appearance defaults to System`() = runTest {
        val scope = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val repository = launchRepository(File(folder.root, "settings.preferences_pb"), scope)
        val viewModel = SettingsViewModel(repository)
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }

        val loaded = settingsLoad(null)
        assertEquals(loaded.appearance, viewModel.uiState.value.appearance)

        val unknown = InMemorySettingsRepository("sepia")
        val unknownModel = SettingsViewModel(unknown)
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { unknownModel.uiState.collect {} }
        assertEquals("sepia", unknown.storedAppearance.first().id)
        assertEquals(settingsLoad("sepia").appearance, unknownModel.uiState.value.appearance)
        assertEquals(loaded.appearance, unknownModel.uiState.value.appearance)
        scope.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun `AC-settings-2 choosing an appearance applies it to the whole app immediately`() = runTest {
        val repository = InMemorySettingsRepository()
        val viewModel = SettingsViewModel(repository)
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
        val step = settingsReduce(settingsLoad(null), selectAppearanceAction(Appearance.DARK))

        viewModel.selectAppearance(Appearance.DARK)

        // MainActivity themes the whole app from the repository's appearance.
        assertEquals(step.state.appearance, viewModel.uiState.value.appearance)
        val effect = step.effects.single() as SettingsEffect.PersistAppearance
        assertEquals(effect.id, repository.storedAppearance.first().id)
        assertTrue(appearanceIsDark(Appearance.DARK, systemIsDark = false))
        assertTrue(appearanceIsDark(Appearance.SYSTEM, systemIsDark = true))
        assertFalse(appearanceIsDark(Appearance.LIGHT, systemIsDark = true))
    }

    @Test
    fun `AC-settings-3 the chosen appearance survives a restart`() = runTest {
        val file = File(folder.root, "settings.preferences_pb")

        val firstLaunch = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        launchRepository(file, firstLaunch).setStoredAppearance("light")
        firstLaunch.coroutineContext[Job]?.cancelAndJoin()

        val secondLaunch = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val restored = launchRepository(file, secondLaunch).storedAppearance.first()
        assertEquals("light", restored.id)
        assertEquals(settingsLoad("light").appearance, settingsLoad(restored.id).appearance)
        secondLaunch.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun `AC-settings-4 shows the app version and build number`() {
        val state = settingsUiState(settingsLoad(null))
        assertEquals(AppIdentity.VERSION, state.version)
        assertEquals(AppIdentity.BUILD, state.build)
    }
}
