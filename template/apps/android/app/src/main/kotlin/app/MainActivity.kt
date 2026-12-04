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
import app.generated.AppSdks
import app.generated.Appearance
import app.generated.appearanceIsDark
import app.generated.settingsLoad

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        AppSdks.attach(this)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as App).container

        setContent {
            // Null until DataStore emits. Skip that first frame rather than flash the wrong theme.
            val stored by container.settingsRepository.storedAppearance.collectAsStateWithLifecycle(initialValue = null)
            val systemIsDark = isSystemInDarkTheme()

            stored?.let { snapshot ->
                val chosen = settingsLoad(snapshot.id).appearance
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

/** Maps the Rust choice onto the system night mode. System follows the device. */
internal fun nightMode(appearance: Appearance): Int = when (appearance) {
    Appearance.SYSTEM -> UiModeManager.MODE_NIGHT_AUTO
    Appearance.LIGHT -> UiModeManager.MODE_NIGHT_NO
    Appearance.DARK -> UiModeManager.MODE_NIGHT_YES
}
