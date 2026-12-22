package dev.geeknative.devtools

import androidx.compose.runtime.Composable

/** Native UI execution tracking. Call sites stay in the app. Recording stays on the host collector. */
object DevTools {
    /** Records one execution. Prefer [measure] when the body can be wrapped. */
    fun track(
        component: String,
        instanceId: String? = null,
        durationMs: Double = 0.0,
        reason: String = "unknown",
    ) {
        ComponentTracker.record(
            component = component,
            instanceId = instanceId,
            durationMs = durationMs,
            reason = UpdateReason.classify(reason),
        )
    }

    /** Times [content] and records that duration as one UI execution. */
    inline fun <T> measure(
        component: String,
        instanceId: String? = null,
        reason: String = "unknown",
        content: () -> T,
    ): T {
        val start = System.nanoTime()
        val value = content()
        track(component, instanceId, (System.nanoTime() - start) / 1_000_000.0, reason)

        return value
    }
}

/** Times a composable body and records that duration as one UI execution. */
@Composable
fun Tracked(
    component: String,
    instanceId: String? = null,
    reason: String = "unknown",
    content: @Composable () -> Unit,
) {
    val start = System.nanoTime()
    content()
    DevTools.track(component, instanceId, (System.nanoTime() - start) / 1_000_000.0, reason)
}
