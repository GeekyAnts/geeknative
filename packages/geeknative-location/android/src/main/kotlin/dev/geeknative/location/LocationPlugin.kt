package dev.geeknative.location

import android.content.Context

/**
 * Host plugin for `geeknative_location`. Returns the same JSON envelope as a native module.
 */
object LocationPlugin {
    @Suppress("UNUSED_PARAMETER")
    suspend fun invoke(context: Context, method: String, payloadJson: String): String {
        val escaped = method.replace("\\", "\\\\").replace("\"", "\\\"")
        return """{"ok":false,"code":"unimplemented","message":"location method '$escaped' is not implemented on Android"}"""
    }
}
