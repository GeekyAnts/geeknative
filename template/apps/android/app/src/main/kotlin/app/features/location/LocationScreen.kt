package app.features.location

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import app.R
import app.core.designsystem.AppCard
import app.core.designsystem.AppTheme
import app.core.designsystem.ControlContentPadding
import app.generated.AppIconSize
import app.generated.AppIcons
import app.generated.AppSize
import app.generated.AppSpacing
import app.generated.AppTypography

@Composable
fun LocationScreen(onBack: () -> Unit) {
    val context = LocalContext.current.applicationContext
    LocationScreen(onBack = onBack, viewModel = viewModel { LocationViewModel.device(context) })
}

@Composable
fun LocationScreen(onBack: () -> Unit, viewModel: LocationViewModel) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    LocationContent(state = state, onBack = onBack, onLocate = viewModel::locate)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LocationContent(state: LocationUiState, onBack: () -> Unit, onLocate: () -> Unit) {
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.location_title)) },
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
            verticalArrangement = Arrangement.spacedBy(AppSpacing.lg),
        ) {
            Button(
                onClick = onLocate,
                enabled = !state.busy,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(AppSize.touchTarget)
                    .testTag("location.show"),
                contentPadding = ControlContentPadding,
            ) {
                Text(stringResource(R.string.location_show))
            }
            state.message?.let { message ->
                Text(
                    stringResource(message.stringId()),
                    modifier = Modifier.testTag("location.message"),
                    style = AppTypography.body,
                    color = AppTheme.colors.onSurfaceVariant,
                )
            }
            if (state.latitude != null && state.longitude != null) {
                AppCard {
                    Text(stringResource(R.string.location_latitude), style = AppTypography.body, color = AppTheme.colors.onSurfaceVariant)
                    Text(state.latitude, modifier = Modifier.testTag("location.latitude"), style = AppTypography.title)
                    Text(stringResource(R.string.location_longitude), style = AppTypography.body, color = AppTheme.colors.onSurfaceVariant)
                    Text(state.longitude, modifier = Modifier.testTag("location.longitude"), style = AppTypography.title)
                }
            }
        }
    }
}

private fun LocationMessage.stringId(): Int = when (this) {
    LocationMessage.Finding -> R.string.location_finding
    LocationMessage.Denied -> R.string.location_denied
    LocationMessage.Unavailable -> R.string.location_unavailable
}

@Preview
@Composable
private fun LocationScreenPreview() {
    AppTheme(darkTheme = false) {
        LocationContent(
            state = LocationUiState(latitude = formatCoordinate(12.971598), longitude = formatCoordinate(77.594562)),
            onBack = {},
            onLocate = {},
        )
    }
}
