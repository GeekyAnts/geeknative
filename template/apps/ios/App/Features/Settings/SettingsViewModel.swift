import Observation

/// Renders Settings state from Rust and performs its effects.
@Observable
final class SettingsViewModel {
    @ObservationIgnored private let repository: any SettingsRepository

    init(repository: any SettingsRepository) {
        self.repository = repository
    }

    private var state: SettingsState {
        settingsLoad(stored: repository.storedAppearance)
    }

    var appearance: Appearance { state.appearance }

    var choices: [Appearance] { appearanceOptions() }

    var versionText: String {
        Strings.settingsAboutVersion(version: AppIdentity.version, build: AppIdentity.build)
    }

    func selectAppearance(_ appearance: Appearance) {
        let step = settingsReduce(state: state, action: App.selectAppearance(appearance: appearance))
        for effect in step.effects {
            switch effect {
            case let .persistAppearance(id):
                repository.setStoredAppearance(id)
            }
        }
    }
}
