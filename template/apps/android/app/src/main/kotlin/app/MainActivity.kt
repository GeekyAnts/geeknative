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
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.core.DevErrorOverlay
import app.core.LocalAppContainer
import app.core.designsystem.AppTheme
import app.core.navigation.AppNavigation
import app.features.notifications.InstallRegistry
import app.features.notifications.NOTIFICATION_ROUTE
import app.features.notifications.NotificationBanner
import app.features.notifications.NotificationPresentation
import app.features.notifications.NotificationRoutes
import app.generated.Appearance
import app.generated.appearanceIsDark
import app.generated.settingsLoad
import kotlinx.coroutines.flow.map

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
        openNotification(intent)

        setContent {
            // Waiting until DataStore emits. Skip that first frame rather than flash the wrong theme.
            val loaded by container.settingsRepository.stored
                .map<String?, AppearanceLoad> { AppearanceLoad.Ready(it) }
                .collectAsStateWithLifecycle(initialValue = AppearanceLoad.Waiting)
            val systemIsDark = isSystemInDarkTheme()

            val snapshot = loaded
            if (snapshot is AppearanceLoad.Ready) {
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
                        val banner by NotificationPresentation.banner.collectAsStateWithLifecycle()
                        Box(Modifier.fillMaxSize()) {
                            AppNavigation()
                            banner?.let { row ->
                                Box(Modifier.align(Alignment.TopCenter).statusBarsPadding()) {
                                    NotificationBanner(
                                        notification = row,
                                        onOpen = {
                                            NotificationRoutes.open(row.route, row.routeParams)
                                            NotificationPresentation.dismissBanner()
                                        },
                                        onDismiss = { NotificationPresentation.dismissBanner() },
                                    )
                                }
                            }
                            DevErrorOverlay()
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openNotification(intent)
    }

    private fun openNotification(intent: Intent) {
        val route = intent.getStringExtra(NOTIFICATION_ROUTE) ?: return
        val params = intent.getStringExtra(app.features.notifications.NOTIFICATION_ROUTE_PARAMS)?.let { raw ->
            runCatching {
                val json = org.json.JSONObject(raw)
                json.keys().asSequence().associateWith { json.getString(it) }
            }.getOrDefault(emptyMap())
        } ?: emptyMap()
        NotificationRoutes.open(route, params)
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
        getSystemService(UiModeManager::class.java).setApplicationNightMode(nightMode(appearance))
    }
}

/** Distinguishes "DataStore has not emitted" from a stored id that is absent. */
private sealed interface AppearanceLoad {
    data object Waiting : AppearanceLoad
    data class Ready(val id: String?) : AppearanceLoad
}

/** Maps the Rust choice onto the system night mode. System follows the device. */
internal fun nightMode(appearance: Appearance): Int = when (appearance) {
    Appearance.SYSTEM -> UiModeManager.MODE_NIGHT_AUTO
    Appearance.LIGHT -> UiModeManager.MODE_NIGHT_NO
    Appearance.DARK -> UiModeManager.MODE_NIGHT_YES
}
