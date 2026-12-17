import SwiftUI
import UIKit

final class PushAppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        PushInbox.save(userInfo)
        completionHandler(.newData)
    }
}

@main
struct AppMain: App {
    @UIApplicationDelegateAdaptor(PushAppDelegate.self) private var pushDelegate
    @State private var container: AppContainer

    init() {
        let container = AppContainer.live()
        _container = State(initialValue: container)
        AppFonts.register()
        SystemNotificationScheduler.shared.start()
        let notifications = container.notificationsRepository
        Task { await InstallRegistry.registerOnLaunch(notifications: notifications) }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(container)
        }
    }
}
