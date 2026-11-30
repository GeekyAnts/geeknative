package app

import android.Manifest
import android.app.UiModeManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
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
import app.features.notifications.InstallRegistry
import app.features.notifications.NOTIFICATION_ROUTE
import app.features.notifications.NotificationRoutes
import app.features.settings.Appearance

class MainActivity : ComponentActivity() {
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val container = (application as App).container
        lifecycleScope.launch {
            if (granted) container.notificationsRepository.setEnabled(true)
            InstallRegistry.sync(this@MainActivity, granted)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        registerInstall()
        enableEdgeToEdge()
        val container = (application as App).container
        // A notification tap starts this activity with the row's route.
        intent.getStringExtra(NOTIFICATION_ROUTE)?.let { NotificationRoutes.open(it) }

        setContent {
            // Null until the stored choice loads. Skip that first frame rather than flash the wrong theme.
            val appearance by container.settingsRepository.appearance.collectAsStateWithLifecycle(initialValue = null)
            val systemIsDark = isSystemInDarkTheme()

            appearance?.let { chosen ->
                val dark = chosen.isDark(systemIsDark)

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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.getStringExtra(NOTIFICATION_ROUTE)?.let { NotificationRoutes.open(it) }
    }

    /** Asks once. A token is stored only after Firebase is configured for this app. */
    private fun registerInstall() {
        if (!InstallRegistry.ready(this)) return
        val needsPrompt = Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            !getSharedPreferences("installs", MODE_PRIVATE).getBoolean("prompted", false)
        if (needsPrompt) {
            getSharedPreferences("installs", MODE_PRIVATE).edit().putBoolean("prompted", true).apply()
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        lifecycleScope.launch {
            val enabled = (application as App).container.notificationsRepository.enabled.first()
            InstallRegistry.sync(this@MainActivity, enabled)
        }
    }

    /** Android 12+ starts the app in this mode; earlier versions have no API for it, so their splash follows the system. */
    private fun applyToSystem(appearance: Appearance) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val mode = when (appearance) {
            Appearance.System -> UiModeManager.MODE_NIGHT_AUTO
            Appearance.Light -> UiModeManager.MODE_NIGHT_NO
            Appearance.Dark -> UiModeManager.MODE_NIGHT_YES
        }
        getSystemService(UiModeManager::class.java).setApplicationNightMode(mode)
    }
}
