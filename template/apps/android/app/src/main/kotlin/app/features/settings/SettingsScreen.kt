package app.features.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.ui.platform.LocalContext
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.tooling.preview.Preview
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.annotation.StringRes
import app.R
import app.core.designsystem.AppCard
import app.generated.Appearance
import app.core.designsystem.AppTheme
import app.generated.AppIconSize
import app.generated.AppIcons
import app.generated.AppIdentity
import app.generated.AppSize
import app.generated.AppSpacing
import app.features.notifications.InstallRegistry
import app.features.notifications.NotificationsRepository
import app.features.notifications.canPostNotifications
import app.generated.AppTypography
import app.generated.appearanceOptions
import app.generated.settingsLoad
import app.generated.viewmodels.SettingsViewModel
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(viewModel: SettingsViewModel, notifications: NotificationsRepository, onBack: () -> Unit) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val notificationsEnabled by notifications.enabled.collectAsStateWithLifecycle(false)
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    fun setNotificationsEnabled(enabled: Boolean) {
        scope.launch { notifications.setEnabled(enabled) }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        setNotificationsEnabled(granted)
        InstallRegistry.sync(context, granted)
    }
    SettingsContent(
        appearance = state.appearance,
        notificationsEnabled = notificationsEnabled,
        onSelectAppearance = viewModel::selectAppearance,
        onNotificationsEnabled = { enabled ->
            if (!enabled || canPostNotifications(context)) {
                setNotificationsEnabled(enabled)
                InstallRegistry.sync(context, enabled)
            } else if (Build.VERSION.SDK_INT >= 33) {
                val activity = context as? android.app.Activity
                val asked = context.getSharedPreferences("installs", android.content.Context.MODE_PRIVATE).getBoolean("prompted", false)
                val blocked = asked && activity != null &&
                    !androidx.core.app.ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.POST_NOTIFICATIONS)
                if (blocked) {
                    context.startActivity(
                        android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName),
                    )
                } else permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        },
        onBack = onBack,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsContent(
    appearance: Appearance,
    notificationsEnabled: Boolean,
    onSelectAppearance: (Appearance) -> Unit,
    onNotificationsEnabled: (Boolean) -> Unit,
    onBack: () -> Unit,
) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.settings_title)) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(AppIcons.back, contentDescription = stringResource(R.string.common_back), modifier = Modifier.size(AppIconSize.md))
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(AppSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(AppSpacing.xl),
        ) {
            AppCard {
                SectionTitle(stringResource(R.string.settings_appearance_title))
                Column(Modifier.selectableGroup().testTag("settings.appearance")) {
                    appearanceOptions().forEach { option ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = AppSize.touchTarget)
                                .selectable(
                                    selected = option == appearance,
                                    onClick = { onSelectAppearance(option) },
                                    role = Role.RadioButton,
                                ),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(AppSpacing.md),
                        ) {
                            RadioButton(selected = option == appearance, onClick = null)
                            Text(stringResource(appearanceLabel(option)), style = AppTypography.body)
                        }
                    }
                }
            }

            AppCard {
                Row(
                    modifier = Modifier.fillMaxWidth().heightIn(min = AppSize.touchTarget),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(AppSpacing.md),
                ) {
                    Column(Modifier.weight(1f)) {
                        SectionTitle(stringResource(R.string.settings_notifications_title))
                        Text(stringResource(R.string.settings_notifications_body), style = AppTypography.body)
                    }
                    Switch(
                        checked = notificationsEnabled,
                        onCheckedChange = onNotificationsEnabled,
                        modifier = Modifier.testTag("settings.notifications"),
                    )
                }
            }

            AppCard {
                SectionTitle(stringResource(R.string.settings_about_title))
                Text(
                    stringResource(R.string.settings_about_version, AppIdentity.VERSION, AppIdentity.BUILD),
                    style = AppTypography.body,
                    modifier = Modifier.testTag("settings.version"),
                )
            }
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text, style = AppTypography.label, color = AppTheme.colors.onSurfaceVariant)
}

/** Contract copy for an appearance id. The choice itself comes from Rust. */
@StringRes
fun appearanceLabel(appearance: Appearance): Int = when (appearance) {
    Appearance.SYSTEM -> R.string.settings_appearance_system
    Appearance.LIGHT -> R.string.settings_appearance_light
    Appearance.DARK -> R.string.settings_appearance_dark
}

@Preview
@Composable
private fun SettingsScreenPreview() {
    AppTheme(darkTheme = false) {
        SettingsContent(appearance = settingsLoad(null).appearance, notificationsEnabled = false, onSelectAppearance = {}, onNotificationsEnabled = {}, onBack = {})
    }
}
