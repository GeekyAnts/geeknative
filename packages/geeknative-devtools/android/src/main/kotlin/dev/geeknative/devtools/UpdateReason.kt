package dev.geeknative.devtools

import java.io.File

/** Marks `hot_reload` only while an Android HOT session is attached. */
object UpdateReason {
    fun classify(explicit: String?, hotSession: Boolean = isHotSession()): String {
        if (!explicit.isNullOrBlank() && explicit != "unknown") return explicit
        return if (hotSession) "hot_reload" else "unknown"
    }

    fun isHotSession(): Boolean {
        if (runtimeLoaded()) return true
        return agentMapped()
    }

    private fun runtimeLoaded(): Boolean =
        runCatching { Class.forName("dev.thuat.hotreload.runtime.ComposeInvalidator") }.isSuccess

    private fun agentMapped(): Boolean =
        runCatching {
            File("/proc/self/maps").useLines { lines ->
                lines.any { line -> line.contains("hotreload") }
            }
        }.getOrDefault(false)
}
