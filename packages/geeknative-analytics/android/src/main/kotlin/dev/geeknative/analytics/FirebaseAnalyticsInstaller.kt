package dev.geeknative.analytics

import android.content.Context
import android.os.Bundle
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics

/** Builds a [GoogleAnalyticsProvider] only when Firebase is already configured. */
internal object FirebaseAnalyticsInstaller {
    fun install(context: Context): GoogleAnalyticsProvider? {
        if (FirebaseApp.getApps(context).isEmpty()) return null
        return GoogleAnalyticsProvider(FirebaseGoogleAnalyticsClient(context))
    }
}

private class FirebaseGoogleAnalyticsClient(context: Context) : GoogleAnalyticsClient {
    private val analytics = FirebaseAnalytics.getInstance(context)

    override fun logEvent(name: String, params: Map<String, AnalyticsValue>) {
        analytics.logEvent(name, bundle(params))
    }

    override fun setUserId(userId: String?) {
        analytics.setUserId(userId)
    }

    override fun setUserProperty(name: String, value: AnalyticsValue) {
        analytics.setUserProperty(name, analyticsString(value))
    }

    override fun reset() {
        analytics.resetAnalyticsData()
    }

    override fun setCollectionEnabled(enabled: Boolean) {
        analytics.setAnalyticsCollectionEnabled(enabled)
    }

    private fun bundle(params: Map<String, AnalyticsValue>): Bundle {
        val bundle = Bundle()
        for ((key, value) in params) {
            when (value) {
                is AnalyticsValue.Text -> bundle.putString(key, value.value)
                is AnalyticsValue.Number -> bundle.putDouble(key, value.value)
                is AnalyticsValue.Bool -> bundle.putString(key, if (value.value) "true" else "false")
            }
        }
        return bundle
    }

    private fun analyticsString(value: AnalyticsValue): String {
        return when (value) {
            is AnalyticsValue.Text -> value.value
            is AnalyticsValue.Bool -> if (value.value) "true" else "false"
            is AnalyticsValue.Number -> {
                val number = value.value
                if (number % 1.0 == 0.0 && number > -1e15 && number < 1e15) {
                    number.toLong().toString()
                } else {
                    number.toString()
                }
            }
        }
    }
}
