package dev.geeknative.widgets

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.DpSize
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceTheme
import androidx.glance.LocalSize
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.currentState
import androidx.glance.state.GlanceStateDefinition
import androidx.glance.state.PreferencesGlanceStateDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Rendering metadata passed to a Jetpack Glance Compose Home Screen widget.
 */
data class GeeknativeWidgetEnvironment(
    val size: DpSize,
    val appWidgetId: Int,
    val isPlaceholder: Boolean,
    val revision: Long,
) {
    /** Canonical size family matching `PlacedWidget.family` (`systemSmall`, `systemMedium`, `systemLarge`). */
    val familyName: String
        get() = classifyFamily(size.width.value.toInt(), size.height.value.toInt())

    companion object {
        fun classifyFamily(minWidthDp: Int, minHeightDp: Int): String = when {
            minHeightDp >= 220 -> "systemLarge"
            minWidthDp >= 200 -> "systemMedium"
            else -> "systemSmall"
        }
    }
}

/**
 * Base Jetpack Glance `GlanceAppWidget` backed by `WidgetsStore` (initial props, snapshots,
 * scheduled timelines, and interactive `ActionCallback` mutations).
 */
abstract class GeeknativeGlanceWidget<Props>(
    val name: String,
    val defaultProps: Props,
) : GlanceAppWidget() {

    override val sizeMode: SizeMode = SizeMode.Exact
    override val stateDefinition: GlanceStateDefinition<Preferences> = PreferencesGlanceStateDefinition

    init {
        GeeknativeWidgetRegistry.register(this)
    }

    abstract fun decodeProps(json: JSONObject): Props

    @Composable
    abstract fun Render(props: Props, environment: GeeknativeWidgetEnvironment)

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val appContext = context.applicationContext
        val appWidgetId = runCatching {
            GlanceAppWidgetManager(appContext).getAppWidgetId(id)
        }.getOrDefault(AppWidgetManager.INVALID_APPWIDGET_ID)

        provideContent {
            val prefs = currentState<Preferences>()
            val revision = prefs[REVISION_KEY] ?: 0L
            val statePropsRaw = prefs[PROPS_JSON_KEY]
            val effectiveJson = WidgetsStore.effectiveProps(appContext, name)
                ?: statePropsRaw?.let { runCatching { JSONObject(it) }.getOrNull() }
            val props = effectiveJson?.let { runCatching { decodeProps(it) }.getOrNull() } ?: defaultProps
            val isPlaceholder = effectiveJson == null
            val size = LocalSize.current

            GlanceTheme {
                Render(
                    props = props,
                    environment = GeeknativeWidgetEnvironment(
                        size = size,
                        appWidgetId = appWidgetId,
                        isPlaceholder = isPlaceholder,
                        revision = revision,
                    ),
                )
            }
        }
    }

    companion object {
        internal val PROPS_JSON_KEY = stringPreferencesKey("geeknative.widgets.props_json")
        internal val REVISION_KEY = longPreferencesKey("geeknative.widgets.revision")
    }
}

/**
 * Base `GlanceAppWidgetReceiver` for registering a GeekNative Jetpack Glance App Widget in `AndroidManifest.xml`.
 */
abstract class GeeknativeWidgetReceiver<W : GeeknativeGlanceWidget<*>>(
    private val widgetInstance: W,
) : GlanceAppWidgetReceiver() {

    override val glanceAppWidget: GlanceAppWidget
        get() = widgetInstance

    init {
        GeeknativeWidgetRegistry.register(widgetInstance)
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        GeeknativeWidgetRegistry.register(widgetInstance)
        WidgetsStore.scheduleNextTimelineTick(context, widgetInstance.name)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        GeeknativeWidgetRegistry.register(widgetInstance)
        WidgetsStore.scheduleNextTimelineTick(context, widgetInstance.name)
        super.onUpdate(context, appWidgetManager, appWidgetIds)
    }
}

/**
 * Process-wide registry and manifest discovery helper for `GeeknativeGlanceWidget` providers.
 */
object GeeknativeWidgetRegistry {
    const val META_DATA_WIDGET_NAME = "dev.geeknative.widgets.name"

    private val widgets = ConcurrentHashMap<String, GeeknativeGlanceWidget<*>>()

    fun register(widget: GeeknativeGlanceWidget<*>) {
        widgets[widget.name] = widget
    }

    fun get(context: Context, name: String): GeeknativeGlanceWidget<*>? {
        widgets[name]?.let { return it }
        val component = findWidgetComponent(context, name) ?: return null
        return instantiateReceiverWidget(context, component)?.also {
            widgets[it.name] = it
        }
    }

    /**
     * Updates all placed instances of [name] (stamping Glance state so Glance always recomposes,
     * plus broadcasting an explicit `ACTION_APPWIDGET_UPDATE` to the matching receiver).
     */
    suspend fun refreshWidget(context: Context, name: String) {
        val appContext = context.applicationContext
        val glanceWidget = get(appContext, name)
        if (glanceWidget != null) {
            runCatching {
                val glanceManager = GlanceAppWidgetManager(appContext)
                val glanceIds = glanceManager.getGlanceIds(glanceWidget.javaClass)
                val latestJson = WidgetsStore.effectiveProps(appContext, name)?.toString()
                for (glanceId in glanceIds) {
                    updateAppWidgetState(appContext, PreferencesGlanceStateDefinition, glanceId) { prefs ->
                        val mutable = prefs.toMutablePreferences()
                        mutable[GeeknativeGlanceWidget.REVISION_KEY] =
                            (prefs[GeeknativeGlanceWidget.REVISION_KEY] ?: 0L) + 1L
                        if (latestJson != null) {
                            mutable[GeeknativeGlanceWidget.PROPS_JSON_KEY] = latestJson
                        } else {
                            mutable.remove(GeeknativeGlanceWidget.PROPS_JSON_KEY)
                        }
                        mutable
                    }
                    glanceWidget.update(appContext, glanceId)
                }
            }
        }

        val component = findWidgetComponent(appContext, name)
        if (component != null) {
            sendExplicitUpdateBroadcast(appContext, component)
        }
    }

    suspend fun refreshAll(context: Context) {
        val appContext = context.applicationContext
        val components = findAllWidgetComponents(appContext)
        val seenNames = HashSet<String>()
        for ((widgetName, component) in components) {
            seenNames.add(widgetName)
            val glanceWidget = get(appContext, widgetName)
            if (glanceWidget != null) {
                refreshWidget(appContext, widgetName)
            } else {
                sendExplicitUpdateBroadcast(appContext, component)
            }
        }
        for (name in widgets.keys) {
            if (seenNames.add(name)) {
                refreshWidget(appContext, name)
            }
        }
    }

    fun findWidgetComponent(context: Context, name: String): ComponentName? {
        val all = findAllWidgetComponents(context)
        all.firstOrNull { it.first == name }?.second?.let { return it }
        return all.firstOrNull { (_, component) ->
            val simple = component.shortClassName.substringAfterLast('.')
            simple == "${name}WidgetReceiver" || simple == "${name}Receiver" || simple == name
        }?.second
    }

    fun findAllWidgetComponents(context: Context): List<Pair<String, ComponentName>> {
        val query = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).setPackage(context.packageName)
        val receivers = if (Build.VERSION.SDK_INT >= 33) {
            context.packageManager.queryBroadcastReceivers(
                query,
                PackageManager.ResolveInfoFlags.of(PackageManager.GET_META_DATA.toLong()),
            )
        } else {
            @Suppress("DEPRECATION")
            context.packageManager.queryBroadcastReceivers(query, PackageManager.GET_META_DATA)
        }
        val result = ArrayList<Pair<String, ComponentName>>()
        for (info in receivers) {
            val activityInfo = info.activityInfo ?: continue
            if (activityInfo.packageName != context.packageName) continue
            val component = ComponentName(activityInfo.packageName, activityInfo.name)
            val metaName = activityInfo.metaData?.getString(META_DATA_WIDGET_NAME)
            val inferredName = metaName ?: activityInfo.name
                .substringAfterLast('.')
                .removeSuffix("WidgetReceiver")
                .removeSuffix("Receiver")
            result.add(inferredName to component)
        }
        return result
    }

    private fun sendExplicitUpdateBroadcast(context: Context, component: ComponentName) {
        val manager = AppWidgetManager.getInstance(context)
        val ids = runCatching { manager.getAppWidgetIds(component) }.getOrDefault(IntArray(0))
        if (ids.isEmpty()) return
        val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
            this.component = component
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        }
        context.sendBroadcast(intent)
    }

    private fun instantiateReceiverWidget(
        context: Context,
        component: ComponentName,
    ): GeeknativeGlanceWidget<*>? = runCatching {
        val clazz = Class.forName(component.className, true, context.classLoader)
        if (!GeeknativeWidgetReceiver::class.java.isAssignableFrom(clazz)) return null
        val receiver = clazz.getDeclaredConstructor().newInstance() as GeeknativeWidgetReceiver<*>
        receiver.glanceAppWidget as? GeeknativeGlanceWidget<*>
    }.getOrNull()
}

/**
 * Internal `BroadcastReceiver` triggered by `AlarmManager` when the next scheduled widget timeline entry arrives.
 */
class GeeknativeWidgetTimelineReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != WidgetsStore.ACTION_TIMELINE_TICK) return
        val name = intent.getStringExtra(WidgetsStore.EXTRA_WIDGET_NAME) ?: return
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.Main.immediate).launch {
            try {
                val active = WidgetsStore.effectiveProps(context, name)
                if (active != null) {
                    // Sync snapshot to active timeline entry without wiping remaining timeline entries.
                    context.applicationContext
                        .getSharedPreferences(WidgetsStore.PREFS, Context.MODE_PRIVATE)
                        .edit()
                        .putString("widget.$name.snapshot", active.toString())
                        .commit()
                }
                GeeknativeWidgetRegistry.refreshWidget(context, name)
                WidgetsStore.scheduleNextTimelineTick(context, name)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
