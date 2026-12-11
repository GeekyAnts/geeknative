package dev.geeknative.video

import android.content.Context

/**
 * Host plugin for `geeknative_video`. One `invoke` entry, same JSON envelope as the other packages.
 */
object VideoPlugin {
    @Suppress("UNUSED_PARAMETER")
    fun invoke(context: Context, method: String, payloadJson: String): String {
        return VideoSession.handle(method, payloadJson)
    }
}
