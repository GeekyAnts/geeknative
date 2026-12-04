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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import app.generated.AppTypography
import app.generated.appearanceOptions
import app.generated.settingsLoad
import app.generated.viewmodels.SettingsViewModel

@Composable
fun SettingsScreen(viewModel: SettingsViewModel, onBack: () -> Unit) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    SettingsContent(appearance = state.appearance, onSelectAppearance = viewModel::selectAppearance, onBack = onBack)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SettingsContent(appearance: Appearance, onSelectAppearance: (Appearance) -> Unit, onBack: () -> Unit) {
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
        SettingsContent(appearance = settingsLoad(null).appearance, onSelectAppearance = {}, onBack = {})
    }
}
