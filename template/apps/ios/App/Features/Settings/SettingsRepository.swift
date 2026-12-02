import Foundation
import Observation

/// Storage key for the appearance id, shared with the Android and web apps.
enum SettingsStorage {
    static let appearanceKey = "settings.appearance"
}

/// Stores the user's preferences. Screens use whichever implementation AppContainer provides.
/// The stored appearance is the raw id. Interpreting it is `settingsLoad`'s job.
protocol SettingsRepository: AnyObject {
    var storedAppearance: String? { get }
    func setStoredAppearance(_ id: String)
}

/// Keeps settings in UserDefaults.
@Observable
final class UserDefaultsSettingsRepository: SettingsRepository {
    private(set) var storedAppearance: String?
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults) {
        self.defaults = defaults
        storedAppearance = defaults.string(forKey: SettingsStorage.appearanceKey)
    }

    func setStoredAppearance(_ id: String) {
        storedAppearance = id
        defaults.set(id, forKey: SettingsStorage.appearanceKey)
    }
}

/// Keeps settings in memory, for previews and tests.
@Observable
final class InMemorySettingsRepository: SettingsRepository {
    private(set) var storedAppearance: String?

    init(storedAppearance: String? = nil) {
        self.storedAppearance = storedAppearance
    }

    func setStoredAppearance(_ id: String) {
        self.storedAppearance = id
    }
}
