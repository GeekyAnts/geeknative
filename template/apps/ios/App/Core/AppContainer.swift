import Foundation
import Observation

/// The app's dependencies, created once at launch. Screens read it from the environment.
/// Swap an implementation here (for example, a backend-backed repository) without touching screens.
@Observable
final class AppContainer {
    let settingsRepository: any SettingsRepository

    init(settingsRepository: any SettingsRepository) {
        self.settingsRepository = settingsRepository
    }

    static func live() -> AppContainer {
        LogicSdk.configureLive()
        LogicRealtime.start()
        return AppContainer(settingsRepository: UserDefaultsSettingsRepository(defaults: .standard))
    }

    /// In-memory dependencies, for previews and tests.
    static func preview() -> AppContainer {
        LogicSdk.configurePreview()
        return AppContainer(settingsRepository: InMemorySettingsRepository())
    }
}
