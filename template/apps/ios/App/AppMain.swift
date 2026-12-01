import SwiftUI

@main
struct AppMain: App {
    @State private var container: AppContainer

    init() {
        let container = AppContainer.live()
        _container = State(initialValue: container)
        AppFonts.register()
        SystemNotificationScheduler.shared.start()
        InstallRegistry.registerOnLaunch(notifications: container.notificationsRepository)
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(container)
        }
    }
}
