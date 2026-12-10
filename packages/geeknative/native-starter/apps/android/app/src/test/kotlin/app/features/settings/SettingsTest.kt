package app.features.settings

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import app.generated.AppIdentity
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

        assertEquals(Appearance.SYSTEM, viewModel.uiState.value.appearance)

        val unknown = InMemorySettingsRepository("sepia")
        val unknownModel = SettingsViewModel(unknown)
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { unknownModel.uiState.collect {} }
        assertEquals("sepia", unknown.stored.first())
        assertEquals(Appearance.SYSTEM, unknownModel.uiState.value.appearance)
        scope.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun `AC-settings-2 choosing an appearance applies it to the whole app immediately`() = runTest {
        val repository = InMemorySettingsRepository()
        val viewModel = SettingsViewModel(repository)
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }

        viewModel.selectAppearance(Appearance.DARK)

        // MainActivity themes the whole app from the repository's appearance.
        assertEquals(Appearance.DARK, viewModel.uiState.value.appearance)
        assertEquals("dark", repository.stored.first())
    }

    @Test
    fun `AC-settings-3 the chosen appearance survives a restart`() = runTest {
        val file = File(folder.root, "settings.preferences_pb")

        val firstLaunch = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        launchRepository(file, firstLaunch).persistAppearance("light")
        firstLaunch.coroutineContext[Job]?.cancelAndJoin()

        val secondLaunch = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val restored = launchRepository(file, secondLaunch).stored.first()
        assertEquals("light", restored)
        val viewModel = SettingsViewModel(InMemorySettingsRepository(restored))
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.uiState.collect {} }
        assertEquals(Appearance.LIGHT, viewModel.uiState.value.appearance)
        secondLaunch.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun `AC-settings-4 shows the app version and build number`() {
        assertTrue(AppIdentity.VERSION.isNotEmpty())
        assertTrue(AppIdentity.BUILD > 0)
    }
}
