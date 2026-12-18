package dev.geeknative.widgets

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Custom `RemoteViews` builder for Android custom notifications created via `geeknative_widgets`.
 */
fun interface GeeknativeNotificationRenderer {
    fun buildRemoteViews(context: Context, notificationId: String, props: JSONObject): RemoteViews
}

/**
 * Registry for custom Android notification `RemoteViews` layouts and interactive `PendingIntent`s.
 * When no custom renderer is registered for a notification factory `name`, `WidgetsPlugin` falls back
 * to standard `Notification.Builder` content.
 */
object GeeknativeCustomNotifications {
    internal const val ACTION_NOTIFICATION_INTERACT = "dev.geeknative.widgets.NOTIFICATION_INTERACT"
    internal const val EXTRA_FACTORY_NAME = "dev.geeknative.widgets.EXTRA_FACTORY_NAME"
    internal const val EXTRA_NOTIFICATION_ID = "dev.geeknative.widgets.EXTRA_NOTIFICATION_ID"
    internal const val EXTRA_TARGET = "dev.geeknative.widgets.EXTRA_TARGET"
    internal const val EXTRA_NEXT_PROPS = "dev.geeknative.widgets.EXTRA_NEXT_PROPS"
    internal const val EXTRA_PATCH_PROPS = "dev.geeknative.widgets.EXTRA_PATCH_PROPS"

    private data class RenderPair(
        val collapsed: GeeknativeNotificationRenderer,
        val expanded: GeeknativeNotificationRenderer?,
    )

    private val renderers = ConcurrentHashMap<String, RenderPair>()

    fun registerRenderer(
        name: String,
        collapsed: GeeknativeNotificationRenderer,
        expanded: GeeknativeNotificationRenderer? = null,
    ) {
        renderers[name] = RenderPair(collapsed, expanded)
    }

    fun unregisterRenderer(name: String) {
        renderers.remove(name)
    }

    internal fun buildViews(
        context: Context,
        name: String,
        notificationId: String,
        props: JSONObject,
    ): Pair<RemoteViews, RemoteViews?>? {
        val pair = renderers[name] ?: return null
        val collapsed = pair.collapsed.buildRemoteViews(context, notificationId, JSONObject(props.toString()))
        val expanded = pair.expanded?.buildRemoteViews(context, notificationId, JSONObject(props.toString()))
        return collapsed to expanded
    }

    /**
     * Creates a `PendingIntent` suitable for `RemoteViews.setOnClickPendingIntent(...)` that updates
     * the custom notification's props in place and queues a `UserInteractionEvent`.
     */
    fun actionPendingIntent(
        context: Context,
        name: String,
        notificationId: String,
        target: String,
        nextProps: JSONObject? = null,
        patchProps: JSONObject? = null,
    ): PendingIntent {
        val intent = Intent(context.applicationContext, GeeknativeNotificationActionReceiver::class.java).apply {
            action = ACTION_NOTIFICATION_INTERACT
            putExtra(EXTRA_FACTORY_NAME, name)
            putExtra(EXTRA_NOTIFICATION_ID, notificationId)
            putExtra(EXTRA_TARGET, target)
            if (nextProps != null) putExtra(EXTRA_NEXT_PROPS, nextProps.toString())
            if (patchProps != null) putExtra(EXTRA_PATCH_PROPS, patchProps.toString())
        }
        val requestCode = "$name:$notificationId:$target".hashCode()
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(context.applicationContext, requestCode, intent, flags)
    }
}

/**
 * Internal `BroadcastReceiver` handling interactive taps on custom Android notifications.
 */
class GeeknativeNotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != GeeknativeCustomNotifications.ACTION_NOTIFICATION_INTERACT) return
        val factoryName = intent.getStringExtra(GeeknativeCustomNotifications.EXTRA_FACTORY_NAME) ?: return
        val notificationId = intent.getStringExtra(GeeknativeCustomNotifications.EXTRA_NOTIFICATION_ID) ?: return
        val target = intent.getStringExtra(GeeknativeCustomNotifications.EXTRA_TARGET) ?: return
        val nextProps = intent.getStringExtra(GeeknativeCustomNotifications.EXTRA_NEXT_PROPS)
            ?.let { runCatching { JSONObject(it) }.getOrNull() }
        val patchProps = intent.getStringExtra(GeeknativeCustomNotifications.EXTRA_PATCH_PROPS)
            ?.let { runCatching { JSONObject(it) }.getOrNull() }

        WidgetsPlugin.handleNotificationInteraction(
            context = context,
            factoryName = factoryName,
            notificationId = notificationId,
            target = target,
            nextProps = nextProps,
            patchProps = patchProps,
        )
    }
}
