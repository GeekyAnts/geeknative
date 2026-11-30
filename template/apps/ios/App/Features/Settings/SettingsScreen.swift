import SwiftUI

struct SettingsScreen: View {
    @ObserveInjection private var injection
    @State private var viewModel: SettingsViewModel

    init(viewModel: SettingsViewModel) {
        _viewModel = State(initialValue: viewModel)
    }

    var body: some View {
        Form {
            Section(Strings.settingsAppearanceTitle) {
                Picker(Strings.settingsAppearanceTitle, selection: Binding(
                    get: { viewModel.appearance },
                    set: { viewModel.selectAppearance($0) }
                )) {
                    ForEach(viewModel.appearanceOptions) { option in
                        Text(option.label).tag(option)
                    }
                }
                .pickerStyle(.inline)
                .labelsHidden()
                .accessibilityIdentifier("settings.appearance")
                .listRowBackground(AppColors.surface)
            }

            Section(Strings.settingsNotificationsTitle) {
                Toggle(Strings.settingsNotificationsBody, isOn: Binding(
                    get: { viewModel.notificationsEnabled },
                    set: { enabled in
                        guard enabled else {
                            viewModel.setNotificationsEnabled(false)
                            InstallRegistry.sync(enabled: false)
                            return
                        }
                        SystemNotificationScheduler.shared.requestPermission { granted in
                            viewModel.setNotificationsEnabled(granted)
                            InstallRegistry.sync(enabled: granted)
                        }
                    }
                ))
                .accessibilityIdentifier("settings.notifications")
                .listRowBackground(AppColors.surface)
            }

            Section(Strings.settingsAboutTitle) {
                Text(viewModel.versionText)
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
}

#Preview {
    NavigationStack {
        SettingsScreen(viewModel: SettingsViewModel(
            repository: InMemorySettingsRepository(),
            notificationsRepository: InMemoryNotificationsRepository()
        ))
    }
}
