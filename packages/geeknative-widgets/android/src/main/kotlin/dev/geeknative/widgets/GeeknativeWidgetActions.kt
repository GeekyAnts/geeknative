package dev.geeknative.widgets

import android.content.Context
import androidx.glance.GlanceId
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import org.json.JSONArray
import org.json.JSONObject

/**
 * Jetpack Glance `ActionCallback` that handles interactive button and toggle taps directly from
 * an Android Home Screen widget without launching the main `Activity`.
 */
class GeeknativeWidgetActionCallback : ActionCallback {
    override suspend fun onAction(
        context: Context,
        glanceId: GlanceId,
        parameters: ActionParameters,
    ) {
        val widgetName = parameters[WIDGET_NAME_PARAM] ?: return
        val target = parameters[TARGET_PARAM] ?: return
        val nextProps = parameters[NEXT_PROPS_PARAM]?.let { runCatching { JSONObject(it) }.getOrNull() }
        val patchProps = parameters[PATCH_PROPS_PARAM]?.let { runCatching { JSONObject(it) }.getOrNull() }

        WidgetsStore.applyInteraction(
            context = context,
            source = widgetName,
            target = target,
            nextProps = nextProps,
            patchProps = patchProps,
        )
        GeeknativeWidgetRegistry.refreshWidget(context, widgetName)
    }

    companion object {
        val WIDGET_NAME_PARAM = ActionParameters.Key<String>("geeknative.widgets.widget_name")
        val TARGET_PARAM = ActionParameters.Key<String>("geeknative.widgets.target")
        val NEXT_PROPS_PARAM = ActionParameters.Key<String>("geeknative.widgets.next_props_json")
        val PATCH_PROPS_PARAM = ActionParameters.Key<String>("geeknative.widgets.patch_props_json")
    }
}

/**
 * Builds a Jetpack Glance [Action] that mutates widget props via [nextProps] or [patchProps],
 * immediately recomposes the Home Screen widget, and records a `UserInteractionEvent` for Rust.
 */
fun geeknativeWidgetAction(
    widgetName: String,
    target: String,
    nextProps: JSONObject? = null,
    patchProps: JSONObject? = null,
): Action {
    val pairs = ArrayList<ActionParameters.Pair<out Any>>(4)
    pairs.add(GeeknativeWidgetActionCallback.WIDGET_NAME_PARAM to widgetName)
    pairs.add(GeeknativeWidgetActionCallback.TARGET_PARAM to target)
    if (nextProps != null) {
        pairs.add(GeeknativeWidgetActionCallback.NEXT_PROPS_PARAM to nextProps.toString())
    }
    if (patchProps != null) {
        pairs.add(GeeknativeWidgetActionCallback.PATCH_PROPS_PARAM to patchProps.toString())
    }
    return actionRunCallback<GeeknativeWidgetActionCallback>(
        actionParametersOf(*pairs.toTypedArray()),
    )
}

/**
 * Convenience Jetpack Glance [Action] that increments a numeric [field] by [delta] on tap.
 */
fun geeknativeWidgetIncrementAction(
    widgetName: String,
    target: String,
    field: String,
    delta: Number = 1,
): Action = geeknativeWidgetAction(
    widgetName = widgetName,
    target = target,
    patchProps = JSONObject().put("\$inc", JSONObject().put(field, delta)),
)

/**
 * Convenience Jetpack Glance [Action] that toggles a boolean [field] on tap.
 */
fun geeknativeWidgetToggleAction(
    widgetName: String,
    target: String,
    field: String,
): Action = geeknativeWidgetAction(
    widgetName = widgetName,
    target = target,
    patchProps = JSONObject().put("\$toggle", JSONArray().put(field)),
)
