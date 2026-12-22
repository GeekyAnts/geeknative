package dev.geeknative.analytics

import android.content.Context

internal interface GoogleAnalyticsClient {
    fun logEvent(name: String, params: Map<String, AnalyticsValue>)
    fun setUserId(userId: String?)
    fun setUserProperty(name: String, value: AnalyticsValue)
    fun reset()
    fun setCollectionEnabled(enabled: Boolean)
}

/**
 * Google Analytics 4. [screen] is sent as `screen_view` with `screen_name`.
 */
class GoogleAnalyticsProvider internal constructor(
    private val client: GoogleAnalyticsClient,
) : AnalyticsProvider {
    override fun track(name: String, params: Map<String, AnalyticsValue>) {
        client.logEvent(name, params)
    }

    override fun screen(name: String, params: Map<String, AnalyticsValue>) {
        val next = LinkedHashMap(params)
        next["screen_name"] = AnalyticsValue.Text(name)
        client.logEvent("screen_view", next)
    }

    override fun identify(userId: String?) {
        client.setUserId(userId)
    }

    override fun setUserProperty(name: String, value: AnalyticsValue) {
        client.setUserProperty(name, value)
    }

    override fun reset() {
        client.reset()
    }

    override fun setCollectionEnabled(enabled: Boolean) {
        client.setCollectionEnabled(enabled)
    }

    companion object {
        /** A provider when a Firebase app is configured, otherwise null. */
        fun install(context: Context): GoogleAnalyticsProvider? = FirebaseAnalyticsInstaller.install(context)
    }
}
