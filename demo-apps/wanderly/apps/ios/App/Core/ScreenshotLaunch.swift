import Foundation

/// Launch arguments the preview script passes so a shot opens on the right screen.
///
/// `-screenshotScreen` is a shots.json id (`home`, `explore`, `bali`, `tegalalang`, `profile`).
/// `-screenshotAppearance` is `light` or `dark`.
enum ScreenshotLaunch {
    static let screenFlag = "-screenshotScreen"
    static let appearanceFlag = "-screenshotAppearance"

    static var isCapturing: Bool {
        ProcessInfo.processInfo.arguments.contains(screenFlag)
    }

    static func argument(_ flag: String) -> String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
        return arguments[index + 1]
    }

    static func appearance() -> Appearance? {
        argument(appearanceFlag).flatMap(Appearance.init(rawValue:))
    }

    /// Tab and stack that show the requested shot. Home is the default.
    static func navigation() -> AppNavigation {
        let navigation = AppNavigation()
        switch argument(screenFlag) {
        case "explore":
            navigation.selectedTab = .explore
        case "profile":
            navigation.selectedTab = .profile
        case "bali":
            navigation.homePath = [.city(destinationId: "bali")]
        case "tegalalang":
            navigation.homePath = [.place(placeId: "bali-tegalalang")]
        default:
            break
        }
        return navigation
    }
}
