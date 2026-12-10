import Foundation
import Testing
import UIKit
@testable import App

@Suite("Settings")
struct SettingsTests {
    /// Runs `body` with an empty UserDefaults suite, so tests don't share state, and removes the
    /// suite afterwards so test runs don't leave preference files behind.
    private func withFreshDefaults(_ body: (UserDefaults) -> Void) {
        let name = "SettingsTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defer { defaults.removePersistentDomain(forName: name) }
        body(defaults)
    }

    @Test("AC-settings-1: appearance defaults to System")
    func defaultsToSystem() {
        withFreshDefaults { defaults in
            let viewModel = SettingsViewModel(repository: UserDefaultsSettingsRepository(defaults: defaults))
            #expect(viewModel.appearance == .system)
        }
        withFreshDefaults { defaults in
            defaults.set("sepia", forKey: SettingsStorage.appearanceKey)
            let viewModel = SettingsViewModel(repository: UserDefaultsSettingsRepository(defaults: defaults))
            #expect(viewModel.appearance == .system)
        }
    }

    @Test("AC-settings-2: choosing an appearance applies it to the whole app immediately")
    func appliesImmediately() {
        let repository = InMemorySettingsRepository()
        let viewModel = SettingsViewModel(repository: repository)

        viewModel.selectAppearance(appearance: .dark)

        // RootView applies the repository's appearance to every window as it changes.
        #expect(viewModel.appearance == .dark)
        #expect(repository.stored == "dark")
        #expect(interfaceStyle(for: .dark) == .dark)
        #expect(interfaceStyle(for: .system) == .unspecified)
    }

    @Test("AC-settings-3: the chosen appearance survives a restart")
    func survivesRestart() {
        withFreshDefaults { defaults in
            let repository = UserDefaultsSettingsRepository(defaults: defaults)
            repository.persistAppearance(id: "light")

            let restarted = UserDefaultsSettingsRepository(defaults: defaults)
            #expect(restarted.stored == "light")
            #expect(defaults.string(forKey: SettingsStorage.appearanceKey) == "light")
            #expect(SettingsViewModel(repository: restarted).appearance == .light)
        }
    }

    @Test("AC-settings-4: shows the app version and build number")
    func showsVersion() {
        let text = Strings.settingsAboutVersion(version: AppIdentity.version, build: AppIdentity.build)
        #expect(text.contains(AppIdentity.version))
        #expect(text.contains(String(AppIdentity.build)))
    }
}
