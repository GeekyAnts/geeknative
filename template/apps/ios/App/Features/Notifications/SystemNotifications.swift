import Foundation
import UIKit
import UserNotifications

/// The tap payload for a local notification. Includes `route` and `routeParams`.
func notificationTapUserInfo(_ notification: AppNotification) -> [String: Any] {
    var userInfo: [String: Any] = [:]
    if let route = notification.route { userInfo["route"] = route }
    if let data = try? JSONSerialization.data(withJSONObject: notification.routeParams),
       let text = String(data: data, encoding: .utf8) {
        userInfo["routeParams"] = text
    }
    return userInfo
}

/// A tap on a system notification. `route` and `routeParams` come from the inbox row.
struct NotificationOpen: Equatable {
    var route: String?
    var routeParams: [String: String]
}

extension Notification.Name {
    /// Posted when the user taps a system notification. `object` is a `NotificationOpen`.
    static let notificationOpened = Notification.Name("notificationOpened")
}

/// Schedules future OS notifications. Immediate rows go through `NotificationPresentation`.
final class SystemNotificationScheduler: NSObject, NotificationScheduler, UNUserNotificationCenterDelegate {
    static let shared = SystemNotificationScheduler()

    private override init() {
        super.init()
    }

    /// Call once at launch, before the first frame, so a tap can open the app.
    func start() {
        UNUserNotificationCenter.current().delegate = self
    }

    func askPermission() async -> Bool {
        await withCheckedContinuation { continuation in
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
                continuation.resume(returning: granted)
            }
        }
    }

    func schedule(_ notification: AppNotification) {
        guard notification.deliverAt != nil, notification.deliveredAt == nil else { return }
        let trigger = trigger(for: notification)
        guard trigger != nil else {
            NotificationPresentation.shared.present(notification)
            return
        }
        add(notification, trigger: trigger)
    }

    /// Posts the OS notification now. Used when the app is not on screen.
    func showNow(_ notification: AppNotification) {
        add(notification, trigger: nil)
    }

    private func add(_ notification: AppNotification, trigger: UNNotificationTrigger?) {
        let content = UNMutableNotificationContent()
        content.title = notification.title
        content.body = notification.body
        content.sound = .default
        content.userInfo = notificationTapUserInfo(notification)
        let request = UNNotificationRequest(identifier: notification.id, content: content, trigger: trigger)
        UNUserNotificationCenter.current().add(request)
    }

    func cancel(id: String) {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [id])
        center.removeDeliveredNotifications(withIdentifiers: [id])
    }

    func cancelAll() {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    /// A future `deliverAt` waits. Anything else is due now.
    private func trigger(for notification: AppNotification) -> UNNotificationTrigger? {
        guard let deliverAt = notification.deliverAt, let date = ISO8601DateFormatter().date(from: deliverAt) else { return nil }
        let interval = date.timeIntervalSinceNow
        guard interval > 0.5 else { return nil }
        return UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false)
    }

    /// The system only calls this while the app is in the foreground. Show the in-app banner.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        PushInbox.save(notification.request.content.userInfo, presentedBySystem: false)
        return []
    }

    /// A tap brings this app forward, then asks the root view to open the row's route.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse
    ) async {
        let info = response.notification.request.content.userInfo
        let open = NotificationOpen(
            route: info["route"] as? String,
            routeParams: PushInbox.routeParams(from: info)
        )
        await MainActor.run {
            NotificationCenter.default.post(name: .notificationOpened, object: open)
        }
    }
}
