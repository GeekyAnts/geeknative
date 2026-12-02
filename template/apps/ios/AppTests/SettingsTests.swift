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
        let loaded = settingsLoad(stored: nil)
        withFreshDefaults { defaults in
            let viewModel = SettingsViewModel(
                repository: UserDefaultsSettingsRepository(defaults: defaults),
                notificationsRepository: InMemoryNotificationsRepository()
            )
            #expect(viewModel.appearance == loaded.appearance)
        }
        withFreshDefaults { defaults in
            defaults.set("sepia", forKey: SettingsStorage.appearanceKey)
            let viewModel = SettingsViewModel(
                repository: UserDefaultsSettingsRepository(defaults: defaults),
                notificationsRepository: InMemoryNotificationsRepository()
            )
            #expect(viewModel.appearance == settingsLoad(stored: "sepia").appearance)
            #expect(viewModel.appearance == loaded.appearance)
        }
    }

    @Test("AC-settings-2: choosing an appearance applies it to the whole app immediately")
    func appliesImmediately() {
        let repository = InMemorySettingsRepository()
        let viewModel = SettingsViewModel(repository: repository, notificationsRepository: InMemoryNotificationsRepository())
        let step = settingsReduce(state: settingsLoad(stored: nil), action: App.selectAppearance(appearance: .dark))

        viewModel.selectAppearance(.dark)

        // RootView applies the repository's appearance to every window as it changes.
        #expect(viewModel.appearance == step.state.appearance)
        switch step.effects.first {
        case let .persistAppearance(id):
            #expect(repository.storedAppearance == id)
        case nil:
            Issue.record("expected a persist effect")
        }
        #expect(interfaceStyle(for: .dark) == .dark)
        #expect(interfaceStyle(for: .system) == .unspecified)
        #expect(appearanceIsDark(appearance: .dark, systemIsDark: false))
        #expect(appearanceIsDark(appearance: .system, systemIsDark: true))
        #expect(!appearanceIsDark(appearance: .light, systemIsDark: true))
    }

    @Test("AC-settings-3: the chosen appearance survives a restart")
    func survivesRestart() {
        withFreshDefaults { defaults in
            let repository = UserDefaultsSettingsRepository(defaults: defaults)
            repository.setStoredAppearance("light")

            let restarted = UserDefaultsSettingsRepository(defaults: defaults)
            #expect(restarted.storedAppearance == "light")
            #expect(defaults.string(forKey: SettingsStorage.appearanceKey) == "light")
            #expect(SettingsViewModel(
                repository: restarted,
                notificationsRepository: InMemoryNotificationsRepository()
            ).appearance == settingsLoad(stored: "light").appearance)
        }
    }

    @Test("AC-settings-4: shows the app version and build number")
    func showsVersion() {
        let text = SettingsViewModel(
            repository: InMemorySettingsRepository(),
            notificationsRepository: InMemoryNotificationsRepository()
        ).versionText
        #expect(text.contains(AppIdentity.version))
        #expect(text.contains(String(AppIdentity.build)))
    }

    @Test("AC-settings-5: notifications default to off")
    func notificationsDefaultOff() {
        let viewModel = SettingsViewModel(
            repository: InMemorySettingsRepository(),
            notificationsRepository: InMemoryNotificationsRepository()
        )
        #expect(viewModel.notificationsEnabled == false)
    }

    @Test("AC-settings-6: turning notifications on is still on after a restart")
    func notificationsSurviveRestart() {
        withFreshDefaults { defaults in
            let viewModel = SettingsViewModel(
                repository: InMemorySettingsRepository(),
                notificationsRepository: UserDefaultsNotificationsRepository(defaults: defaults)
            )
            viewModel.setNotificationsEnabled(true)
            #expect(viewModel.notificationsEnabled)

            let again = UserDefaultsNotificationsRepository(defaults: defaults)
            #expect(again.enabled)
            #expect(defaults.string(forKey: "notifications.enabled") == "on")
        }
    }
}
