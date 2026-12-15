package dev.geeknative.widgets

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Bundle
import androidx.compose.runtime.Composable
import androidx.glance.Button
import androidx.glance.layout.Column
import androidx.glance.text.Text
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

internal data class SampleAndroidProps(
    val title: String,
    val count: Int,
    val active: Boolean = false,
)

internal class SampleGlanceWidget : GeeknativeGlanceWidget<SampleAndroidProps>(
    name = "Counter",
    defaultProps = SampleAndroidProps(title = "Default", count = 0),
) {
    override fun decodeProps(json: JSONObject): SampleAndroidProps = SampleAndroidProps(
        title = json.optString("title", "Default"),
        count = json.optInt("count", 0),
        active = json.optBoolean("active", false),
    )

    @Composable
    override fun Render(props: SampleAndroidProps, environment: GeeknativeWidgetEnvironment) {
        Column {
            Text(text = props.title)
            Text(text = props.count.toString())
            Button(
                text = "+1",
                onClick = geeknativeWidgetIncrementAction(
                    widgetName = name,
                    target = "increment",
                    field = "count",
                    delta = 1,
                ),
            )
        }
    }
}

internal class SampleWidgetReceiver : GeeknativeWidgetReceiver<SampleGlanceWidget>(SampleGlanceWidget())

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WidgetsHostTest {
    private val context = ApplicationProvider.getApplicationContext<Application>()

    @Before
    fun clearStore() {
        context.applicationInfo.targetSdkVersion = 35
        context.getSharedPreferences(WidgetsPlugin.PREFS, Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test
    fun unknownMethodIsAnErrorEnvelope() = runBlocking {
        val body = JSONObject(WidgetsPlugin.invoke(context, "charge_now", "{}"))
        assertFalse(body.getBoolean("ok"))
        assertEquals("method_not_found", body.getString("code"))
        assertTrue(body.getString("message").contains("charge_now"))
    }

    @Test
    fun liveActivitiesAreUnavailableOnAndroid() = runBlocking {
        val start = JSONObject(WidgetsPlugin.invoke(context, "start", """{"name":"Delivery","props":{}}"""))
        assertEquals("unavailable", start.getString("code"))
        assertTrue(start.getString("message").contains("Live Activities"))
    }

    @Test
    fun initialPropsSnapshotTimelineAndReloadLifecycle() = runBlocking {
        // Compile & register sample Glance widget.
        val sampleWidget = SampleGlanceWidget()
        assertEquals("Counter", sampleWidget.name)

        val missing = JSONObject(WidgetsPlugin.invoke(context, "update_snapshot", """{"name":"Counter","props":{"count":1}}"""))
        assertEquals("missing_layout", missing.getString("code"))

        val created = JSONObject(WidgetsPlugin.invoke(context, "create_widget", """{"name":"Counter","initial_props":{"title":"Starter","count":0}}"""))
        assertTrue(created.getBoolean("ok"))
        assertTrue(created.isNull("data"))

        // Initial props resolve before any snapshot or timeline is published.
        val initialSnap = JSONObject(WidgetsPlugin.invoke(context, "get_snapshot", """{"name":"Counter"}"""))
        assertTrue(initialSnap.getBoolean("ok"))
        assertEquals("Starter", initialSnap.getJSONObject("data").getString("title"))
        assertEquals(0, initialSnap.getJSONObject("data").getInt("count"))

        // Multi-entry timeline resolves past entry now and schedules future transition.
        val nowMs = System.currentTimeMillis()
        val futureMs = nowMs + 60_000L
        val timelineBody = JSONObject()
            .put("name", "Counter")
            .put(
                "entries",
                JSONArray()
                    .put(JSONObject().put("date", nowMs - 1_000L).put("props", JSONObject().put("title", "Now").put("count", 2)))
                    .put(JSONObject().put("date", futureMs).put("props", JSONObject().put("title", "Later").put("count", 9))),
            )
        val updatedTimeline = JSONObject(WidgetsPlugin.invoke(context, "update_timeline", timelineBody.toString()))
        assertTrue(updatedTimeline.getBoolean("ok"))

        val readTimeline = JSONObject(WidgetsPlugin.invoke(context, "get_timeline", """{"name":"Counter"}"""))
        assertTrue(readTimeline.getBoolean("ok"))
        assertEquals(2, readTimeline.getJSONArray("data").length())

        val currentActive = JSONObject(WidgetsPlugin.invoke(context, "get_snapshot", """{"name":"Counter"}"""))
        assertEquals("Now", currentActive.getJSONObject("data").getString("title"))
        assertEquals(2, currentActive.getJSONObject("data").getInt("count"))
        assertEquals(9, checkNotNull(WidgetsStore.effectiveProps(context, "Counter", futureMs + 1_000L)).getInt("count"))

        // Explicit snapshot overrides timeline.
        val snapshot = JSONObject(WidgetsPlugin.invoke(context, "update_snapshot", """{"name":"Counter","props":{"title":"Pinned","count":5}}"""))
        assertTrue(snapshot.getBoolean("ok"))
        val afterSnap = JSONObject(WidgetsPlugin.invoke(context, "get_snapshot", """{"name":"Counter"}"""))
        assertEquals(5, afterSnap.getJSONObject("data").getInt("count"))

        val reload = JSONObject(WidgetsPlugin.invoke(context, "reload", """{"name":"Counter"}"""))
        assertTrue(reload.getBoolean("ok"))
        val reloadAll = JSONObject(WidgetsPlugin.invoke(context, "reload_all", "{}"))
        assertTrue(reloadAll.getBoolean("ok"))

        val config = JSONObject(WidgetsPlugin.invoke(
            context,
            "set_configuration_parameter_enum",
            """{"name":"Counter","parameter_name":"city","options":[{"name":"Austin","value":"aus"}]}""",
        ))
        assertTrue(config.getBoolean("ok"))
        assertEquals(1, WidgetsStore.configurationOptions(context, "Counter", "city").length())

        val directory = JSONObject(WidgetsPlugin.invoke(context, "widgets_directory", "{}"))
        assertTrue(directory.getBoolean("ok"))
        assertTrue(directory.getString("data").startsWith("file:"))

        val placed = JSONObject(WidgetsPlugin.invoke(context, "get_placed_widgets", "{}"))
        assertTrue(placed.getBoolean("ok"))
        assertEquals(0, placed.getJSONArray("data").length())

        val pinSupported = JSONObject(WidgetsPlugin.invoke(context, "is_pin_widget_supported", "{}"))
        assertTrue(pinSupported.getBoolean("ok"))

        val bad = JSONObject(WidgetsPlugin.invoke(context, "update_snapshot", "{}"))
        assertEquals("invalid_payload", bad.getString("code"))
    }

    @Test
    fun interactiveWidgetActionsMutatePropsAndQueueInteractionEvents() = runBlocking {
        JSONObject(WidgetsPlugin.invoke(context, "create_widget", """{"name":"Counter","initial_props":{"title":"Tap","count":3,"active":false}}"""))

        val patch = JSONObject()
            .put("\$inc", JSONObject().put("count", 2))
            .put("\$toggle", JSONArray().put("active"))
        val updated = WidgetsStore.applyInteraction(
            context = context,
            source = "Counter",
            target = "increment",
            patchProps = patch,
        )
        assertEquals(5, updated.getInt("count"))
        assertTrue(updated.getBoolean("active"))

        val eventsResp = JSONObject(WidgetsPlugin.invoke(context, "take_user_interactions", "{}"))
        assertTrue(eventsResp.getBoolean("ok"))
        val events = eventsResp.getJSONArray("data")
        assertEquals(1, events.length())
        assertEquals("Counter", events.getJSONObject(0).getString("source"))
        assertEquals("increment", events.getJSONObject(0).getString("target"))
        assertEquals(5, events.getJSONObject(0).getJSONObject("props").getInt("count"))

        val drained = JSONObject(WidgetsPlugin.invoke(context, "take_user_interactions", "{}"))
        assertEquals(0, drained.getJSONArray("data").length())
    }

    @Test
    fun placedWidgetsSerializesNumericWidgetIdForRustBridge() = runBlocking {
        val component = ComponentName(context.packageName, SampleWidgetReceiver::class.java.name)
        val shadowPm = shadowOf(context.packageManager)
        val receiverInfo = shadowPm.addReceiverIfNotPresent(component)
        receiverInfo.metaData = Bundle().apply {
            putString(GeeknativeWidgetRegistry.META_DATA_WIDGET_NAME, "Counter")
        }
        shadowPm.addIntentFilterForReceiver(component, IntentFilter(AppWidgetManager.ACTION_APPWIDGET_UPDATE))

        val manager = AppWidgetManager.getInstance(context)
        val widgetId = shadowOf(manager).createWidget(SampleWidgetReceiver::class.java, android.R.layout.simple_list_item_1)

        val placedResp = JSONObject(WidgetsPlugin.invoke(context, "get_placed_widgets", """{"name":"Counter"}"""))
        assertTrue(placedResp.getBoolean("ok"))
        val items = placedResp.getJSONArray("data")
        assertEquals(1, items.length())
        val item = items.getJSONObject(0)
        assertEquals("Counter", item.getString("name"))
        assertTrue("widget_id must be a JSON integer for Rust Option<i32>", item.get("widget_id") is Int)
        assertEquals(widgetId, item.getInt("widget_id"))
    }

    @Test
    fun postNeedsPermissionThenUpdatesAndCancels() = runBlocking {
        val early = JSONObject(WidgetsPlugin.invoke(context, "post", """{"name":"Order","props":{"status":"Preparing"}}"""))
        assertEquals("missing_layout", early.getString("code"))

        val created = JSONObject(WidgetsPlugin.invoke(context, "create_custom_notification", """{"name":"Order"}"""))
        assertTrue(created.getBoolean("ok"))

        val denied = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","title":"Order","text":"Preparing"}}""",
        ))
        assertEquals("permission_denied", denied.getString("code"))

        shadowOf(context).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)

        val color = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","color":"blue"}}""",
        ))
        assertEquals("invalid_payload", color.getString("code"))
        assertTrue(color.getString("message").contains("#RRGGBB"))

        val channel = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","channel_id":"missing"}}""",
        ))
        assertEquals("invalid_payload", channel.getString("code"))
        assertTrue(channel.getString("message").contains("missing"))

        val icon = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-1","small_icon":"does_not_exist_icon"}}""",
        ))
        assertEquals("invalid_payload", icon.getString("code"))

        val posted = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing","step":1},"options":{"id":"order-1","title":"Order","text":"Preparing","color":"#336699"}}""",
        ))
        assertTrue(posted.getBoolean("ok"))
        assertEquals("order-1", posted.getJSONObject("data").getString("id"))
        assertEquals("Preparing", posted.getJSONObject("data").getJSONObject("props").getString("status"))

        // Interactive notification broadcast updates notification props and emits UserInteractionEvent.
        val actionReceiver = GeeknativeNotificationActionReceiver()
        actionReceiver.onReceive(
            context,
            Intent(GeeknativeCustomNotifications.ACTION_NOTIFICATION_INTERACT).apply {
                putExtra(GeeknativeCustomNotifications.EXTRA_FACTORY_NAME, "Order")
                putExtra(GeeknativeCustomNotifications.EXTRA_NOTIFICATION_ID, "order-1")
                putExtra(GeeknativeCustomNotifications.EXTRA_TARGET, "advance")
                putExtra(GeeknativeCustomNotifications.EXTRA_PATCH_PROPS, """{"${'$'}inc":{"step":1},"status":"On the way"}""")
            },
        )
        val afterTap = JSONObject(WidgetsPlugin.invoke(context, "get_props", """{"id":"order-1"}"""))
        assertEquals("On the way", afterTap.getJSONObject("data").getString("status"))
        assertEquals(2, afterTap.getJSONObject("data").getInt("step"))
        val notifEvents = JSONObject(WidgetsPlugin.invoke(context, "take_user_interactions", "{}")).getJSONArray("data")
        assertEquals(1, notifEvents.length())
        assertEquals("order-1", notifEvents.getJSONObject(0).getString("notification_id"))

        val fetched = JSONObject(WidgetsPlugin.invoke(context, "get", """{"name":"Order","id":"order-1"}"""))
        assertEquals("order-1", fetched.getJSONObject("data").getString("id"))
        val active = JSONObject(WidgetsPlugin.invoke(context, "get_active", """{"name":"Order"}"""))
        assertEquals(1, active.getJSONArray("data").length())

        val updated = JSONObject(WidgetsPlugin.invoke(
            context,
            "update_notification",
            """{"id":"order-1","props":{"status":"Delivered"},"options":{"text":"Delivered"}}""",
        ))
        assertTrue(updated.getBoolean("ok"))
        val next = JSONObject(WidgetsPlugin.invoke(context, "get_props", """{"id":"order-1"}"""))
        assertEquals("Delivered", next.getJSONObject("data").getString("status"))

        val cancelled = JSONObject(WidgetsPlugin.invoke(context, "cancel", """{"id":"order-1"}"""))
        assertTrue(cancelled.getBoolean("ok"))
        val gone = JSONObject(WidgetsPlugin.invoke(context, "get_props", """{"id":"order-1"}"""))
        assertEquals("not_found", gone.getString("code"))
        val empty = JSONObject(WidgetsPlugin.invoke(context, "get", """{"name":"Order","id":"order-1"}"""))
        assertTrue(empty.isNull("data"))

        val manager = context.getSystemService(NotificationManager::class.java)
        shadowOf(manager).setNotificationsEnabled(false)
        val blocked = JSONObject(WidgetsPlugin.invoke(
            context,
            "post",
            """{"name":"Order","props":{"status":"Preparing"},"options":{"id":"order-2"}}""",
        ))
        assertEquals("not_allowed", blocked.getString("code"))
    }
}
