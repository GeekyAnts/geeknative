package dev.geeknative.analytics

/** A param or user-property value. Nested objects are not a value. */
sealed class AnalyticsValue {
    data class Text(val value: String) : AnalyticsValue()
    data class Number(val value: Double) : AnalyticsValue()
    data class Bool(val value: Boolean) : AnalyticsValue()
}

/** One analytics platform. Register it once with [AnalyticsPlugin.use]. */
interface AnalyticsProvider {
    fun track(name: String, params: Map<String, AnalyticsValue>)
    fun screen(name: String, params: Map<String, AnalyticsValue>)
    fun identify(userId: String?)
    fun setUserProperty(name: String, value: AnalyticsValue)
    fun reset()
    fun setCollectionEnabled(enabled: Boolean)
}
