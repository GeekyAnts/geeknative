package app

import android.app.UiModeManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.core.LocalAppContainer
import app.core.designsystem.AppTheme
import app.core.navigation.AppNavigation
import app.features.settings.Appearance
import app.features.settings.appearanceFromId
import app.features.settings.appearanceIsDark
import app.generated.AppSdks
import kotlinx.coroutines.flow.map

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        AppSdks.attach(this)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as App).container

        setContent {
            // Waiting until DataStore emits. Skip that first frame rather than flash the wrong theme.
            val loaded by container.settingsRepository.stored
                .map<String?, AppearanceLoad> { AppearanceLoad.Ready(it) }
                .collectAsStateWithLifecycle(initialValue = AppearanceLoad.Waiting)
            val systemIsDark = isSystemInDarkTheme()

            val snapshot = loaded
            if (snapshot is AppearanceLoad.Ready) {
                val chosen = appearanceFromId(snapshot.id)
                val dark = appearanceIsDark(chosen, systemIsDark)

                // Tell the system too, so the next cold start (the splash screen before any app code
                // runs) is already in the chosen appearance instead of flashing the system's.
                LaunchedEffect(chosen) { applyToSystem(chosen) }

                // Keep the system bar icons readable when the app's appearance differs from the system's.
                DisposableEffect(dark) {
                    enableEdgeToEdge(
                        statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { dark },
                        navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT) { dark },
                    )
                    onDispose {}
                }

                CompositionLocalProvider(LocalAppContainer provides container) {
                    AppTheme(darkTheme = dark) {
                        AppNavigation()
                    }
                }
            }
        }
    }

    /** Android 12+ starts the app in this mode; earlier versions have no API for it, so their splash follows the system. */
    private fun applyToSystem(appearance: Appearance) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        getSystemService(UiModeManager::class.java).setApplicationNightMode(nightMode(appearance))
    }
}

/** Distinguishes "DataStore has not emitted" from a stored id that is absent. */
private sealed interface AppearanceLoad {
    data object Waiting : AppearanceLoad
    data class Ready(val id: String?) : AppearanceLoad
}

/** Maps the chosen appearance onto the system night mode. System follows the device. */
internal fun nightMode(appearance: Appearance): Int = when (appearance) {
    Appearance.SYSTEM -> UiModeManager.MODE_NIGHT_AUTO
    Appearance.LIGHT -> UiModeManager.MODE_NIGHT_NO
    Appearance.DARK -> UiModeManager.MODE_NIGHT_YES
}
