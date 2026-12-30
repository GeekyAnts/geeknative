import Foundation
import Observation
import UIKit

/// Chooses the in-app banner or the OS notification, and holds the suppress hook.
@Observable
final class NotificationPresentation: NotificationPresenter {
    static let shared = NotificationPresentation()

    /// The banner currently on screen. RootView draws it.
    var banner: AppNotification?
    /// Chat sets this when the destination named by the row is already open.
    var shouldSuppress: (AppNotification) -> Bool = { _ in false }
    /// Tests set this. Live code leaves it nil and reads the app state.
    var isForegroundOverride: Bool?
    /// Tests record OS posts. Live code leaves it nil and uses the scheduler.
    var postOs: ((AppNotification) -> Void)?

    private init() {}

    var isForeground: Bool {
        isForegroundOverride ?? (UIApplication.shared.applicationState == .active)
    }

    func present(_ notification: AppNotification) {
        if shouldSuppress(notification) { return }
        if isForeground {
            banner = notification
        } else if let postOs {
            postOs(notification)
        } else {
            SystemNotificationScheduler.shared.showNow(notification)
        }
    }

    func dismissBanner() {
        banner = nil
    }

    /// Hands due rows to this presenter. Call on launch and when the app becomes active.
    func deliverDue(using repository: any NotificationsRepository) {
        repository.deliverDue(now: NotificationsCoding.now(), presenter: self)
    }
}

extension NotificationsCoding {
    static func now() -> String {
        ISO8601DateFormatter().string(from: Date())
    }

    static func isFuture(_ deliverAt: String, now: String = now()) -> Bool {
        deliverAt > now
    }
}
