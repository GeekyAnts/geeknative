import Foundation
import Observation

/// Storage key for the appearance id, shared with the Android and web apps.
enum SettingsStorage {
    static let appearanceKey = "settings.appearance"
}

/// Keeps settings in UserDefaults. The stored appearance is the raw id.
@Observable
final class UserDefaultsSettingsRepository: SettingsRepository {
    private(set) var stored: String?
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults) {
        self.defaults = defaults
        stored = defaults.string(forKey: SettingsStorage.appearanceKey)
    }

    func persistAppearance(id: String) {
        stored = id
        defaults.set(id, forKey: SettingsStorage.appearanceKey)
    }
}

/// Keeps settings in memory, for previews and tests.
@Observable
final class InMemorySettingsRepository: SettingsRepository {
    private(set) var stored: String?

    init(stored: String? = nil) {
        self.stored = stored
    }

    func persistAppearance(id: String) {
        self.stored = id
    }
}
