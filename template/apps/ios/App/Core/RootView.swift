import SwiftUI
import UIKit

/// The navigation root. Also applies the chosen appearance to every window.
struct RootView: View {
    @Environment(AppContainer.self) private var container
    @State private var path: [Route] = []
    @State private var presentation = NotificationPresentation.shared

    var body: some View {
        NavigationStack(path: $path) {
            HomeScreen()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .settings:
                        SettingsScreen(
                            viewModel: SettingsViewModel(repository: container.settingsRepository),
                            notificationsRepository: container.notificationsRepository
                        )
                    }
                }
        }
        .onChange(of: container.settingsRepository.stored, initial: true) { _, stored in
            apply(settingsLoad(stored: stored).appearance)
        }
        .onReceive(NotificationCenter.default.publisher(for: .notificationOpened)) { note in
            // A tap already opened this app. Show the screen the row points at.
            let open = note.object as? NotificationOpen
            path = NotificationRoutes.path(for: open?.route, routeParams: open?.routeParams ?? [:])
        }
        .overlay(alignment: .top) {
            if let banner = presentation.banner {
                NotificationBanner(
                    notification: banner,
                    onOpen: {
                        path = NotificationRoutes.path(for: banner.route, routeParams: banner.routeParams)
                        presentation.dismissBanner()
                    },
                    onDismiss: { presentation.dismissBanner() }
                )
            }
        }
        .overlay(alignment: .bottom) { DevErrorOverlay() }
        .onAppear {
            if ProcessInfo.processInfo.arguments.contains("-showNotificationBanner") {
                presentation.banner = AppNotification(
                        id: "ui-banner",
                        kind: "reminder",
                        title: "Banner title",
                        body: "Banner body",
                        createdAt: "2026-01-01T00:00:00Z",
                        readAt: nil,
                        route: "home",
                        routeParams: [:],
                        deliverAt: "2026-01-01T00:00:00Z",
                        deliveredAt: nil
                    )
            }
        }
    }

    /// Overrides the style on the windows themselves, so sheets and alerts follow too.
    private func apply(_ appearance: Appearance) {
        let style = interfaceStyle(for: appearance)
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows {
                window.overrideUserInterfaceStyle = style
            }
        }
    }
}

/// Maps the Rust choice onto UIKit. System follows the device.
func interfaceStyle(for appearance: Appearance) -> UIUserInterfaceStyle {
    switch appearance {
    case .system: .unspecified
    case .light: .light
    case .dark: .dark
    }
}
