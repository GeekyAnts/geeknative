package app.features.notifications

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import app.R
import app.core.designsystem.AppTheme
import app.core.designsystem.shadow
import app.generated.AppElevation
import app.generated.AppIconSize
import app.generated.AppIcons
import app.generated.AppRadius
import app.generated.AppSpacing
import app.generated.AppTypography
import kotlinx.coroutines.delay

/** In-app banner for a due row while the app is on screen. */
@Composable
fun NotificationBanner(
    notification: AppNotification,
    onOpen: () -> Unit,
    onDismiss: () -> Unit,
) {
    LaunchedEffect(notification.id) {
        delay(4_000)
        onDismiss()
    }
    val label = stringResource(R.string.notifications_banner_label)
    Surface(
        modifier = Modifier
            .padding(AppSpacing.lg)
            .fillMaxWidth()
            .shadow(AppElevation.low, RoundedCornerShape(AppRadius.lg))
            .testTag("notifications.banner")
            .semantics { contentDescription = label },
        shape = RoundedCornerShape(AppRadius.lg),
        color = AppTheme.colors.surface,
        contentColor = AppTheme.colors.onSurface,
    ) {
        Row(
            modifier = Modifier.padding(AppSpacing.lg),
            horizontalArrangement = Arrangement.spacedBy(AppSpacing.md),
            verticalAlignment = Alignment.Top,
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .clickable(onClick = onOpen),
                horizontalArrangement = Arrangement.spacedBy(AppSpacing.md),
            ) {
                Icon(
                    AppIcons.bell,
                    contentDescription = null,
                    modifier = Modifier.size(AppIconSize.md),
                )
                Column(verticalArrangement = Arrangement.spacedBy(AppSpacing.xs)) {
                    Text(notification.title, style = AppTypography.title)
                    Text(notification.body, style = AppTypography.body, color = AppTheme.colors.onSurfaceVariant)
                }
            }
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.testTag("notifications.bannerDismiss"),
            ) {
                Text(stringResource(R.string.notifications_banner_dismiss))
            }
        }
    }
}
