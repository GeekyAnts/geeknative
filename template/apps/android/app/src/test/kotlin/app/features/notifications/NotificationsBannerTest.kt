package app.features.notifications

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import app.core.designsystem.AppTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NotificationsBannerTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `AC-notifications-8 the banner shows the row title and body and dismiss hides it`() {
        var visible by mutableStateOf(true)
        compose.setContent {
            AppTheme(darkTheme = false) {
                if (visible) {
                    NotificationBanner(
                        notification = AppNotification(
                            id = "due",
                            kind = "reminder",
                            title = "Banner title",
                            body = "Banner body",
                            createdAt = "2026-01-01T00:00:00Z",
                            deliverAt = "2026-01-01T00:00:00Z",
                        ),
                        onOpen = {},
                        onDismiss = { visible = false },
                    )
                }
            }
        }
        compose.onNodeWithTag("notifications.banner").assertIsDisplayed()
        compose.onNodeWithText("Banner title").assertIsDisplayed()
        compose.onNodeWithText("Banner body").assertIsDisplayed()
        compose.onNodeWithTag("notifications.bannerDismiss").performClick()
        compose.onNodeWithTag("notifications.banner").assertDoesNotExist()
    }
}
