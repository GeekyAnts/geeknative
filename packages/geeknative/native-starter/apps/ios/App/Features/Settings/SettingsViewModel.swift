import Observation

/// The appearance choice. Stored ids are `system`, `light`, and `dark`.
enum Appearance: Hashable {
    case system, light, dark
}

/// A missing or unknown stored id is System.
func appearanceFromId(_ stored: String?) -> Appearance {
    switch stored {
    case "light": .light
    case "dark": .dark
    default: .system
    }
}

func appearanceId(_ appearance: Appearance) -> String {
    switch appearance {
    case .system: "system"
    case .light: "light"
    case .dark: "dark"
    }
}

func appearanceOptions() -> [Appearance] {
    [.system, .light, .dark]
}

func appearanceIsDark(appearance: Appearance, systemIsDark: Bool) -> Bool {
    switch appearance {
    case .dark: true
    case .light: false
    case .system: systemIsDark
    }
}

/// Stores the raw appearance id. Implementations stay in the app.
protocol SettingsRepository: AnyObject {
    var stored: String? { get }
    func persistAppearance(id: String)
}

/// Loads the stored appearance, publishes the choice, and persists a new one.
@Observable
final class SettingsViewModel {
    @ObservationIgnored private let repository: any SettingsRepository
    private(set) var appearance: Appearance

    init(repository: any SettingsRepository) {
        self.repository = repository
        appearance = appearanceFromId(repository.stored)
    }

    func selectAppearance(appearance: Appearance) {
        self.appearance = appearance
        repository.persistAppearance(id: appearanceId(appearance))
    }
}
