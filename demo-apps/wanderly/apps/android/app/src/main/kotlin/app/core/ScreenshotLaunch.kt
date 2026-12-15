package app.core

import android.content.Intent
import app.core.navigation.Route
import app.features.settings.Appearance

/**
 * Intent extras the preview script passes so a shot opens on the right screen.
 *
 * - `screenshotScreen`: shots.json id (`home`, `explore`, `bali`, `tegalalang`, `profile`)
 * - `screenshotAppearance`: `light` or `dark`
 */
data class ScreenshotLaunch(
    val screen: String,
    val appearance: Appearance,
) {
    fun routes(): List<Route> = when (screen) {
        "explore" -> listOf(Route.Explore())
        "profile" -> listOf(Route.Profile)
        "bali" -> listOf(Route.Home, Route.City("bali"))
        "tegalalang" -> listOf(Route.Home, Route.Place("bali-tegalalang"))
        else -> listOf(Route.Home)
    }

    companion object {
        const val SCREEN_EXTRA = "screenshotScreen"
        const val APPEARANCE_EXTRA = "screenshotAppearance"

        fun from(intent: Intent?): ScreenshotLaunch? {
            val screen = intent?.getStringExtra(SCREEN_EXTRA)?.takeIf { it.isNotBlank() } ?: return null
            val appearance = when (intent.getStringExtra(APPEARANCE_EXTRA)) {
                "light" -> Appearance.Light
                "dark" -> Appearance.Dark
                else -> Appearance.System
            }
            return ScreenshotLaunch(screen, appearance)
        }
    }
}
