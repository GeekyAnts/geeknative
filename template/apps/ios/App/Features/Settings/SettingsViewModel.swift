import Observation

/// Renders Settings state from Rust and performs its effects.
@Observable
final class SettingsViewModel {
    @ObservationIgnored private let repository: any SettingsRepository
    @ObservationIgnored private let notificationsRepository: any NotificationsRepository

    init(repository: any SettingsRepository, notificationsRepository: any NotificationsRepository) {
        self.repository = repository
        self.notificationsRepository = notificationsRepository
        notificationsEnabled = notificationsRepository.enabled
    }

    private var state: SettingsState {
        settingsLoad(stored: repository.storedAppearance)
    }

    var appearance: Appearance { state.appearance }

    var choices: [Appearance] { appearanceOptions() }

    /// The device preference. Off until the user turns it on.
    var notificationsEnabled: Bool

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

    func setNotificationsEnabled(_ enabled: Bool) {
        notificationsEnabled = enabled
        notificationsRepository.setEnabled(enabled)
    }
}
