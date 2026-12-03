package app.features.location

import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import app.R
import app.core.AppContainer
import app.core.LocalAppContainer
import app.core.designsystem.AppTheme
import com.geeknative.location.GeoLocation
import com.geeknative.location.LocationErrorCode
import com.geeknative.location.LocationException
import app.core.navigation.AppNavigation
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LocationTest {
    @get:Rule
    val compose = createComposeRule()

    private fun string(id: Int) = ApplicationProvider.getApplicationContext<Context>().getString(id)

    @Test
    fun `AC-location-1 the Location entry opens the Location screen`() {
        compose.setContent {
            CompositionLocalProvider(LocalAppContainer provides AppContainer.preview()) {
                AppTheme(darkTheme = false) { AppNavigation() }
            }
        }
        compose.onNodeWithTag("home.openLocation").performClick()
        compose.onNodeWithText(string(R.string.location_title)).assertIsDisplayed()
        compose.onNodeWithText(string(R.string.location_show)).assertIsDisplayed()
    }

    @Test
    fun `AC-location-2 a successful read shows latitude and longitude`() {
        val viewModel = LocationViewModel {
            GeoLocation(latitude = 12.971598, longitude = 77.594562, accuracy = 5.0, timestamp = 10)
        }
        compose.setContent {
            AppTheme(darkTheme = false) {
                LocationScreen(onBack = {}, viewModel = viewModel)
            }
        }
        compose.onNodeWithTag("location.show").performClick()
        compose.onNodeWithTag("location.latitude").assertIsDisplayed()
        compose.onNodeWithText("12.971598").assertIsDisplayed()
        compose.onNodeWithTag("location.longitude").assertIsDisplayed()
        compose.onNodeWithText("77.594562").assertIsDisplayed()
    }

    @Test
    fun `AC-location-3 a denied permission shows the denied message`() {
        val viewModel = LocationViewModel {
            throw LocationException(LocationErrorCode.PERMISSION_DENIED, "denied")
        }
        compose.setContent {
            AppTheme(darkTheme = false) {
                LocationScreen(onBack = {}, viewModel = viewModel)
            }
        }
        compose.onNodeWithTag("location.show").performClick()
        compose.onNodeWithTag("location.message").assertIsDisplayed()
        compose.onNodeWithText(string(R.string.location_denied)).assertIsDisplayed()
        compose.onAllNodesWithTag("location.latitude").assertCountEquals(0)
    }
}
