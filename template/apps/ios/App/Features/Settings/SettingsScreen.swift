import SwiftUI

struct SettingsScreen: View {
    @State private var viewModel: SettingsViewModel

    init(viewModel: SettingsViewModel) {
        _viewModel = State(initialValue: viewModel)
    }

    var body: some View {
        Form {
            Section(Strings.settingsAppearanceTitle) {
                Picker(Strings.settingsAppearanceTitle, selection: Binding(
                    get: { viewModel.appearance },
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
        SettingsScreen(viewModel: SettingsViewModel(repository: InMemorySettingsRepository()))
    }
}
