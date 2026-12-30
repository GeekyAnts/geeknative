package app.features.notifications

import android.content.Context
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ProcessLifecycleOwner
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** Chooses the in-app banner or the OS notification, and holds the suppress hook. */
object NotificationPresentation : NotificationPresenter {
    private val bannerState = MutableStateFlow<AppNotification?>(null)
    val banner: StateFlow<AppNotification?> = bannerState

    /** Chat sets this when the destination named by the row is already open. */
    var shouldSuppress: (AppNotification) -> Boolean = { false }
    /** Tests set this. Live code leaves it null and reads the process lifecycle. */
    var isForegroundOverride: Boolean? = null
    /** Tests record OS posts. Live code leaves it null and uses the scheduler. */
    var postOs: ((AppNotification) -> Unit)? = null

    lateinit var appContext: Context
        private set

    fun install(context: Context) {
        appContext = context.applicationContext
    }

    val isForeground: Boolean
        get() = isForegroundOverride
            ?: ProcessLifecycleOwner.get().lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)

    override fun present(notification: AppNotification) {
        if (shouldSuppress(notification)) return
        if (isForeground) bannerState.value = notification
        else postOs?.invoke(notification) ?: SystemNotificationScheduler.show(appContext, notification)
    }

    fun dismissBanner() {
        bannerState.value = null
    }

    suspend fun deliverDue(repository: NotificationsRepository) {
        repository.deliverDue(NotificationsCoding.now(), this)
    }
}

fun NotificationsCoding.now(): String = Instant.now().toString()

fun NotificationsCoding.isFuture(deliverAt: String, now: String = now()): Boolean = deliverAt > now

fun notificationIsDeliverable(notification: AppNotification, enabled: Boolean): Boolean =
    enabled && notification.deliverAt != null && notification.deliveredAt == null
