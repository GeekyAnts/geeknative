package dev.geeknative.keepawake

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicReference

/**
 * Geeknative registers plugins with the application context. Window flags still need the
 * resumed activity, which this records from the process start.
 */
internal object HostActivity {
    private val resumed = AtomicReference<WeakReference<Activity>?>(null)
    private val installedApp = AtomicReference<Application?>(null)

    fun resolve(context: Context): Activity? {
        if (context is Activity) return context
        install(context)
        val activity = resumed.get()?.get() ?: return null
        if (activity.isFinishing || activity.isDestroyed) return null
        return activity
    }

    fun install(context: Context) {
        val app = context.applicationContext as? Application ?: return
        if (installedApp.get() === app) return
        synchronized(this) {
            if (installedApp.get() === app) return
            app.registerActivityLifecycleCallbacks(callbacks)
            installedApp.set(app)
        }
    }

    internal fun clearForTest() {
        resumed.set(null)
    }

    private val callbacks = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityResumed(activity: Activity) {
            resumed.set(WeakReference(activity))
            KeepAwakePlugin.reapply(activity)
        }

        override fun onActivityDestroyed(activity: Activity) {
            val current = resumed.get()?.get()
            if (current === activity) resumed.set(null)
        }

        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
        override fun onActivityStarted(activity: Activity) = Unit
        override fun onActivityPaused(activity: Activity) = Unit
        override fun onActivityStopped(activity: Activity) = Unit
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
    }
}
