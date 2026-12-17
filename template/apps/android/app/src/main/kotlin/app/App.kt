package app

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import app.core.AppContainer
import app.core.LogicRealtime

class App : Application() {
    /** The app's dependencies, created once at launch. */
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer.live(this)
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                LogicRealtime.foreground()
            }

            override fun onStop(owner: LifecycleOwner) {
                LogicRealtime.background()
            }
        })
    }
}
