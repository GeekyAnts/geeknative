import Observation

/// Owns the Rust Settings store, publishes its snapshot, and performs its effects.
@Observable
final class SettingsViewModel {
    @ObservationIgnored private let repository: any SettingsRepository
    @ObservationIgnored private let notificationsRepository: any NotificationsRepository
    @ObservationIgnored private let store: SettingsStore
    private var snapshot: SettingsState

    init(repository: any SettingsRepository, notificationsRepository: any NotificationsRepository) {
        self.repository = repository
        self.notificationsRepository = notificationsRepository
        notificationsEnabled = notificationsRepository.enabled
        let store = SettingsStore(stored: repository.storedAppearance)
        self.store = store
        self.snapshot = store.state()
    }

    var appearance: Appearance { snapshot.appearance }

    var choices: [Appearance] { appearanceOptions() }

    /// The device preference. Off until the user turns it on.
    var notificationsEnabled: Bool

    var versionText: String {
        Strings.settingsAboutVersion(version: AppIdentity.version, build: AppIdentity.build)
    }

    func selectAppearance(_ appearance: Appearance) {
        let effects = store.dispatch(action: App.selectAppearance(appearance: appearance))
        for effect in effects {
            switch effect {
            case let .persistAppearance(id):
                repository.setStoredAppearance(id)
            }
        }
        snapshot = store.state()
    }

    func setNotificationsEnabled(_ enabled: Bool) {
        notificationsEnabled = enabled
        notificationsRepository.setEnabled(enabled)
    }
}
