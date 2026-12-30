package app.features.notifications

import app.core.notificationsDataStore
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.time.Instant
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json

private val pushJson = Json { ignoreUnknownKeys = true }

/**
 * Writes a push into the local inbox. FCM calls this while the app is running.
 * A tap on a background notification also carries the same data extras.
 */
class PushMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val notification = message.toInboxRow() ?: return
        NotificationPresentation.install(this)
        runBlocking {
            val repository = DataStoreNotificationsRepository(notificationsDataStore)
            repository.scheduler = SystemNotificationScheduler(this@PushMessagingService)
            repository.presenter = NotificationPresentation
            repository.shouldSuppress = NotificationPresentation.shouldSuppress
            repository.upsert(notification)
        }
    }
}

internal fun RemoteMessage.toInboxRow(): AppNotification? {
    val title = data["title"] ?: notification?.title ?: return null
    val id = data["id"] ?: return null
    if (title.isEmpty() || id.isEmpty()) return null
    val body = data["body"] ?: notification?.body.orEmpty()
    val routeParams = data["routeParams"]?.let { raw ->
        runCatching { pushJson.decodeFromString<Map<String, String>>(raw) }.getOrNull()
    } ?: emptyMap()
    if (data["routeParams"] != null && routeParams.isEmpty() && data["routeParams"] != "{}") return null
    return AppNotification(
        id = id,
        kind = data["kind"]?.takeIf { it.isNotEmpty() } ?: "push",
        title = title,
        body = body,
        createdAt = data["createdAt"]?.takeIf { it.isNotEmpty() } ?: Instant.now().toString(),
        route = data["route"]?.takeIf { it.isNotEmpty() },
        routeParams = routeParams,
        deliverAt = data["createdAt"]?.takeIf { it.isNotEmpty() } ?: Instant.now().toString(),
        deliveredAt = if (NotificationPresentation.isForeground) null else Instant.now().toString(),
    )
}
