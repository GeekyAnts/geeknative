package app.features.notifications

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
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
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NotificationsTest {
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

    private fun repository(file: File, scope: CoroutineScope) = DataStoreNotificationsRepository(
        PreferenceDataStoreFactory.create(scope = scope, produceFile = { file }),
    )

    private fun note(
        id: String,
        createdAt: String,
        readAt: String? = null,
        deliverAt: String? = null,
    ) = AppNotification(id = id, kind = "reminder", title = id, body = "body", createdAt = createdAt, readAt = readAt, deliverAt = deliverAt)

    @Test
    fun deliveryDefaultsToOffAndTheInboxIsEmpty() = runTest {
        val scope = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val repository = repository(File(folder.root, "empty.preferences_pb"), scope)
        assertFalse(repository.enabled.first())
        assertTrue(repository.list().isEmpty())
        scope.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun listsUnreadFirstThenNewest() = runTest {
        val repository = InMemoryNotificationsRepository()
        repository.upsert(note("old-unread", "2026-01-01T00:00:00Z"))
        repository.upsert(note("new-read", "2026-03-01T00:00:00Z", readAt = "2026-03-02T00:00:00Z"))
        repository.upsert(note("new-unread", "2026-02-01T00:00:00Z"))
        assertEquals(listOf("new-unread", "old-unread", "new-read"), repository.list().map { it.id })
    }

    @Test
    fun markReadKeepsTheFirstTimestampAndDismissRemovesTheRow() = runTest {
        val repository = InMemoryNotificationsRepository(
            listOf(note("a", "2026-01-01T00:00:00Z"), note("b", "2026-01-02T00:00:00Z")),
        )
        repository.markRead("a", "2026-01-03T00:00:00Z")
        repository.markRead("a", "2026-01-04T00:00:00Z")
        assertEquals("2026-01-03T00:00:00Z", repository.list().first { it.id == "a" }.readAt)
        repository.markAllRead("2026-01-05T00:00:00Z")
        assertTrue(repository.list().all { it.readAt != null })
        repository.dismiss("b")
        assertEquals(listOf("a"), repository.list().map { it.id })
    }

    @Test
    fun theLocalInboxSurvivesANewRepositoryOnTheSameStore() = runTest {
        val file = File(folder.root, "kept.preferences_pb")
        val first = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val stored = repository(file, first)
        stored.upsert(note("kept", "2026-01-01T00:00:00Z").copy(route = "home", routeParams = mapOf("tab" to "saved")))
        stored.setEnabled(true)
        first.coroutineContext[Job]?.cancelAndJoin()

        val second = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val again = repository(file, second)
        assertTrue(again.enabled.first())
        assertEquals(mapOf("tab" to "saved"), again.list().single().routeParams)
        assertTrue(NotificationsCoding.decode("not json").isEmpty())
        second.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun presentsADueNotificationOnceAndStaysQuietWhenDeliveryIsOff() = runTest {
        val scope = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val repository = repository(File(folder.root, "due.preferences_pb"), scope)
        repository.upsert(note("due", "2026-01-01T00:00:00Z", deliverAt = "2026-01-02T00:00:00Z"))
        val early = mutableListOf<String>()
        repository.deliverDue("2026-01-01T00:00:00Z") { early += it.id }
        assertTrue(early.isEmpty())

        repository.setEnabled(true)
        val presented = mutableListOf<String>()
        repository.deliverDue("2026-01-02T00:00:00Z") { presented += it.id }
        repository.deliverDue("2026-01-03T00:00:00Z") { presented += it.id }
        assertEquals(listOf("due"), presented)
        assertEquals("2026-01-02T00:00:00Z", repository.list().single().deliveredAt)
        scope.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun aRemoteInboxUsesTheGatewayAndKeepsThePreferenceOnTheDevice() = runTest {
        val scope = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val preferences = repository(File(folder.root, "remote.preferences_pb"), scope)
        val gateway = MemoryGateway(mutableListOf(note("server", "2026-01-01T00:00:00Z", deliverAt = "2026-01-02T00:00:00Z")))
        val repository = RemoteNotificationsRepository(gateway, preferences)
        assertFalse(repository.enabled.first())
        repository.setEnabled(true)
        assertTrue(preferences.enabled.first())
        val presented = mutableListOf<String>()
        repository.deliverDue("2026-01-02T00:00:00Z") { presented += it.id }
        assertEquals(listOf("server"), presented)
        assertEquals("2026-01-02T00:00:00Z", gateway.items.single().deliveredAt)
        repository.dismiss("server")
        assertTrue(repository.list().isEmpty())
        scope.coroutineContext[Job]?.cancelAndJoin()
    }

    @Test
    fun `AC-notifications-1 a row with deliverAt null is stored and is not presented`() = runTest {
        val repository = InMemoryNotificationsRepository()
        repository.setEnabled(true)
        repository.upsert(note("quiet", "2026-01-01T00:00:00Z"))
        val presented = mutableListOf<String>()
        repository.deliverDue("2026-01-02T00:00:00Z") { presented += it.id }
        assertTrue(presented.isEmpty())
        assertEquals(listOf("quiet"), repository.list().map { it.id })
    }

    @Test
    fun `AC-notifications-2 a due row in the foreground shows the banner not the OS`() {
        NotificationPresentation.isForegroundOverride = true
        NotificationPresentation.shouldSuppress = { false }
        val os = mutableListOf<String>()
        NotificationPresentation.postOs = { os += it.id }
        NotificationPresentation.dismissBanner()
        NotificationPresentation.present(note("due", "2026-01-01T00:00:00Z", deliverAt = "2026-01-01T00:00:00Z"))
        assertEquals("due", NotificationPresentation.banner.value?.id)
        assertTrue(os.isEmpty())
        NotificationPresentation.dismissBanner()
        NotificationPresentation.isForegroundOverride = null
        NotificationPresentation.postOs = null
    }

    @Test
    fun `AC-notifications-3 a due row in the background posts an OS notification`() {
        NotificationPresentation.isForegroundOverride = false
        NotificationPresentation.shouldSuppress = { false }
        val os = mutableListOf<String>()
        NotificationPresentation.postOs = { os += it.id }
        NotificationPresentation.dismissBanner()
        NotificationPresentation.present(note("due", "2026-01-01T00:00:00Z", deliverAt = "2026-01-01T00:00:00Z"))
        assertEquals(null, NotificationPresentation.banner.value)
        assertEquals(listOf("due"), os)
        NotificationPresentation.isForegroundOverride = null
        NotificationPresentation.postOs = null
    }

    @Test
    fun `AC-notifications-4 when delivery is off a due row is stored and is not presented`() = runTest {
        val repository = InMemoryNotificationsRepository()
        repository.upsert(note("due", "2026-01-01T00:00:00Z", deliverAt = "2026-01-01T00:00:00Z"))
        val presented = mutableListOf<String>()
        repository.deliverDue("2026-01-02T00:00:00Z") { presented += it.id }
        assertTrue(presented.isEmpty())
        assertEquals(listOf("due"), repository.list().map { it.id })
    }

    @Test
    fun `AC-notifications-5 the suppress hook skips both surfaces`() = runTest {
        val scope = CoroutineScope(UnconfinedTestDispatcher(testScheduler) + Job())
        val repository = repository(File(folder.root, "suppress.preferences_pb"), scope)
        repository.setEnabled(true)
        repository.shouldSuppress = { true }
        repository.upsert(note("due", "2026-01-01T00:00:00Z", deliverAt = "2026-01-01T00:00:00Z"))
        val presented = mutableListOf<String>()
        repository.deliverDue("2026-01-02T00:00:00Z") { presented += it.id }
        assertTrue(presented.isEmpty())
        scope.coroutineContext[Job]?.cancelAndJoin()
        NotificationPresentation.isForegroundOverride = true
        NotificationPresentation.shouldSuppress = { true }
        NotificationPresentation.dismissBanner()
        NotificationPresentation.present(note("due", "2026-01-01T00:00:00Z", deliverAt = "2026-01-01T00:00:00Z"))
        assertEquals(null, NotificationPresentation.banner.value)
        NotificationPresentation.shouldSuppress = { false }
        NotificationPresentation.isForegroundOverride = null
    }

    @Test
    fun `AC-notifications-6 a tap payload includes route and routeParams`() {
        val open = NotificationOpen("settings", mapOf("tab" to "saved"))
        assertEquals("settings", open.route)
        assertEquals(mapOf("tab" to "saved"), open.routeParams)
    }

    @Test
    fun `AC-notifications-7 setUserId is stored for the next install sync`() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        InstallRegistry.setUserId(context, "user_123")
        assertEquals("user_123", context.getSharedPreferences("installs", android.content.Context.MODE_PRIVATE).getString("userId", ""))
        InstallRegistry.setUserId(context, "")
    }

    private class MemoryGateway(val items: MutableList<AppNotification>) : NotificationGateway {
        override suspend fun list(): List<AppNotification> = items.toList()

        override suspend fun save(notification: AppNotification) {
            items.removeAll { it.id == notification.id }
            items += notification
        }

        override suspend fun remove(id: String) {
            items.removeAll { it.id == id }
        }
    }
}
