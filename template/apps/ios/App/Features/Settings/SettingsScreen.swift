import SwiftUI
import UIKit
import UserNotifications

struct SettingsScreen: View {
    @ObserveInjection private var injection
    @State private var viewModel: SettingsViewModel
    private let notificationsRepository: any NotificationsRepository
    @State private var notificationsEnabled: Bool

    init(viewModel: SettingsViewModel, notificationsRepository: any NotificationsRepository) {
        _viewModel = State(initialValue: viewModel)
        self.notificationsRepository = notificationsRepository
        _notificationsEnabled = State(initialValue: notificationsRepository.enabled)
    }

    var body: some View {
        let appearance = viewModel.appearance
        Form {
            Section(Strings.settingsAppearanceTitle) {
                Picker(Strings.settingsAppearanceTitle, selection: Binding(
                    get: { appearance },
                    set: { viewModel.selectAppearance(appearance: $0) }
                )) {
                    ForEach(appearanceOptions(), id: \.self) { option in
                        Text(appearanceLabel(option)).tag(option)
                    }
                }
                .pickerStyle(.inline)
                .labelsHidden()
                .accessibilityIdentifier("settings.appearance")
                .listRowBackground(AppColors.surface)
            }

            Section(Strings.settingsNotificationsTitle) {
                Toggle(Strings.settingsNotificationsBody, isOn: Binding(
                    get: { notificationsEnabled },
                    set: { enabled in
                        guard enabled else {
                            setNotificationsEnabled(false)
                            InstallRegistry.sync(enabled: false)
                            return
                        }
                        Task { @MainActor in
                            let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
                            switch status {
                            case .notDetermined:
                                let granted = await SystemNotificationScheduler.shared.askPermission()
                                setNotificationsEnabled(granted)
                                InstallRegistry.sync(enabled: granted)
                            case .denied:
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    await UIApplication.shared.open(url)
                                }
                            default:
                                setNotificationsEnabled(true)
                                InstallRegistry.sync(enabled: true)
                            }
                        }
                    }
                ))
                .accessibilityIdentifier("settings.notifications")
                .listRowBackground(AppColors.surface)
            }

            Section(Strings.settingsAboutTitle) {
                Text(Strings.settingsAboutVersion(version: AppIdentity.version, build: AppIdentity.build))
                    .foregroundStyle(AppColors.onSurfaceVariant)
                    .accessibilityIdentifier("settings.version")
                    .listRowBackground(AppColors.surface)
            }
        }
        // The form keeps its native layout, but sits on the design tokens like the other screens.
        .scrollContentBackground(.hidden)
        .background(AppColors.background)
        .navigationTitle(Strings.settingsTitle)
        .enableInjection()
    }

    private func setNotificationsEnabled(_ enabled: Bool) {
        notificationsEnabled = enabled
        notificationsRepository.setEnabled(enabled)
    }
}

/// Contract copy for an appearance id. The choice itself comes from Rust.
func appearanceLabel(_ appearance: Appearance) -> String {
    switch appearance {
    case .system: Strings.settingsAppearanceSystem
    case .light: Strings.settingsAppearanceLight
    case .dark: Strings.settingsAppearanceDark
    }
}

#Preview {
    NavigationStack {
        SettingsScreen(
            viewModel: SettingsViewModel(repository: InMemorySettingsRepository()),
            notificationsRepository: InMemoryNotificationsRepository()
        )
    }
}
